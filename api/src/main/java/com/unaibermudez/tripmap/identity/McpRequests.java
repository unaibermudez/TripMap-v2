package com.unaibermudez.tripmap.identity;

import com.unaibermudez.tripmap.platform.QuotaExceededException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Las solicitudes de conexión (ADR 0011): las crea el asistente, y la primera cuenta que abre una es la
 * única que puede aprobarla o cancelarla, una vez. Bloquean primero la cuenta, como {@link McpConnections}.
 */
@Service
class McpRequests {

    private final JdbcClient jdbc;
    private final McpConnections connections;
    private final RefreshTokenService sessions;
    private final McpProperties properties;

    McpRequests(JdbcClient jdbc, McpConnections connections, RefreshTokenService sessions, McpProperties properties) {
        this.jdbc = jdbc;
        this.connections = connections;
        this.sessions = sessions;
        this.properties = properties;
    }

    record Request(UUID id, String clientId, String clientName, String redirectUri, Instant expiresAt) {
    }

    /** Guarda una solicitud ya comprobada. {@code codeChallenge} es siempre S256. */
    UUID create(McpClients.Client client, String redirectUri, String codeChallenge, String state) {
        UUID id = UUID.randomUUID();
        Instant now = Instant.now();
        jdbc.sql("""
                INSERT INTO mcp_authorization (id, client_id, client_name, redirect_uri, code_challenge, state,
                    can_publish, can_delete, created_at, expires_at)
                VALUES (:id, :client, :name, :redirect, :challenge, :state, false, false, :now, :expires)""")
                .param("id", id).param("client", client.id()).param("name", client.name())
                .param("redirect", redirectUri).param("challenge", codeChallenge).param("state", state)
                .param("now", Timestamp.from(now)).param("expires", Timestamp.from(now.plus(properties.requestTtl())))
                .update();
        return id;
    }

    /** La solicitud, que desde ahora es de esta cuenta. Vacío si no existe, ha caducado, ya se usó o es de otra. */
    @Transactional
    Optional<Request> open(UUID userId, UUID requestId) {
        requireActive(userId);
        return jdbc.sql("""
                UPDATE mcp_authorization SET user_id = :user
                WHERE id = :id AND (user_id IS NULL OR user_id = :user) AND code_hash IS NULL AND expires_at > :now
                RETURNING id, client_id, client_name, redirect_uri, expires_at""")
                .param("user", userId).param("id", requestId).param("now", Timestamp.from(Instant.now()))
                .query((rs, i) -> new Request(rs.getObject("id", UUID.class), rs.getString("client_id"),
                        rs.getString("client_name"), rs.getString("redirect_uri"),
                        rs.getTimestamp("expires_at").toInstant()))
                .optional();
    }

    /**
     * Aprueba la solicitud y da la dirección de vuelta, con el código. Pide una sesión viva de la misma
     * cuenta: el token de acceso sigue valiendo unos minutos después de cerrarlas todas. Se mira con la
     * cuenta ya bloqueada, así que restablecer la contraseña a la vez o se ve aquí o anula el código.
     */
    @Transactional
    Optional<String> approve(UUID userId, UUID requestId, String sessionCookie, boolean publish, boolean delete) {
        requireActive(userId);
        if (!sessions.activeSessionUser(sessionCookie).equals(Optional.of(userId))) {
            throw new NeedsSessionException();
        }
        Instant now = Instant.now();
        if (connections.countActive(userId, now) >= properties.maxConnections()) {
            throw new QuotaExceededException("mcp_connections", properties.maxConnections());
        }
        String code = connections.newValue();
        return jdbc.sql("""
                UPDATE mcp_authorization SET code_hash = :hash, can_publish = :publish, can_delete = :delete,
                    expires_at = :expires
                WHERE id = :id AND user_id = :user AND code_hash IS NULL AND expires_at > :now
                RETURNING redirect_uri, state""")
                .param("hash", RefreshTokenService.hash(code)).param("publish", publish).param("delete", delete)
                .param("expires", Timestamp.from(now.plus(properties.codeTtl())))
                .param("id", requestId).param("user", userId).param("now", Timestamp.from(now))
                .query((rs, i) -> callback(rs, "code", code)).optional();
    }

    /** Descarta la solicitud y da la dirección de vuelta, con {@code access_denied}. */
    @Transactional
    Optional<String> cancel(UUID userId, UUID requestId) {
        requireActive(userId);
        return jdbc.sql("""
                DELETE FROM mcp_authorization
                WHERE id = :id AND user_id = :user AND code_hash IS NULL AND expires_at > :now
                RETURNING redirect_uri, state""")
                .param("id", requestId).param("user", userId).param("now", Timestamp.from(Instant.now()))
                .query((rs, i) -> callback(rs, "error", "access_denied")).optional();
    }

    /** La dirección de vuelta al asistente. {@code iss} va siempre (RFC 9207). */
    String callback(String redirectUri, String name, String value, String state) {
        return redirectUri + (redirectUri.contains("?") ? "&" : "?") + name + "=" + encode(value)
                + "&iss=" + encode(properties.issuer()) + (state == null ? "" : "&state=" + encode(state));
    }

    private String callback(ResultSet rs, String name, String value) throws SQLException {
        return callback(rs.getString("redirect_uri"), name, value, rs.getString("state"));
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private void requireActive(UUID userId) {
        if (!connections.lockAccount(userId)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "La cuenta ya no está activa");
        }
    }

    static class NeedsSessionException extends RuntimeException {

        NeedsSessionException() {
            super("La sesión de esta cuenta se ha cerrado. Vuelve a entrar para conectar el asistente.", null, false,
                    false);
        }
    }
}
