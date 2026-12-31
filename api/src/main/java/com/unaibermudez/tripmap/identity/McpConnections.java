package com.unaibermudez.tripmap.identity;

import com.unaibermudez.tripmap.platform.QuotaExceededException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Las conexiones de los asistentes, sus códigos y sus tokens (ADR 0011). Los
 * valores son opacos, de 256 bits, y solo se guarda su SHA-256.
 *
 * <p>Orden de bloqueo: cuenta, conexión, token (o código). Todo lo que cambia
 * algo busca primero de quién es sin bloquear, bloquea la cuenta y vuelve a
 * leer. Con la cuenta bloqueada no hay otro cambio a la vez, tampoco su
 * borrado ni su desactivación, que empiezan por la misma fila.
 */
@Service
class McpConnections {

    private static final Logger log = LoggerFactory.getLogger(McpConnections.class);

    /** Sin revocar y con algún token por gastar: la que lleva 30 días sin renovarse ya no sirve. */
    private static final String ACTIVE = """
            c.revoked_at IS NULL AND c.expires_at > :now AND EXISTS (SELECT 1 FROM mcp_token t
                WHERE t.connection_id = c.id AND t.rotated_at IS NULL AND t.expires_at > :now)""";

    private final SecureRandom random = new SecureRandom();
    private final JdbcClient jdbc;
    private final McpProperties properties;

    McpConnections(JdbcClient jdbc, McpProperties properties) {
        this.jdbc = jdbc;
        this.properties = properties;
    }

    /** Lo que la persona ha aprobado. {@code codeChallenge} es siempre S256. */
    record Approval(UUID userId, String clientId, String clientName, String redirectUri, String codeChallenge,
            boolean publish, boolean delete) {
    }

    /** Los tokens de una conexión, con su valor: solo para la respuesta al cliente. */
    record Issued(String accessToken, String refreshToken, Duration expiresIn, boolean publish, boolean delete) {

        /** Sin los valores, para que no acaben en un log por descuido. */
        @Override
        public String toString() {
            return "Issued[publish=" + publish + ", delete=" + delete + "]";
        }
    }

    /** Quién llama y qué puede hacer. */
    record Access(UUID connectionId, UUID userId, boolean publish, boolean delete) {
    }

    record Connection(UUID id, String clientId, String clientName, boolean publish, boolean delete, Instant createdAt,
            Instant lastUsedAt, Instant expiresAt) {
    }

    private record Code(UUID id, String clientId, String clientName, String redirectUri, String codeChallenge,
            boolean publish, boolean delete, Instant expiresAt, UUID connectionId) {
    }

    private record Refresh(UUID id, UUID connectionId, String clientId, boolean publish, boolean delete,
            Instant expiresAt, Instant rotatedAt, Instant connectionExpiresAt, boolean revoked) {
    }

    /** Un código de un solo uso para lo aprobado. 409 si la cuenta ya tiene el máximo de conexiones. */
    @Transactional
    String createCode(Approval approval) {
        if (!lockAccount(approval.userId())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "La cuenta ya no está activa");
        }
        Instant now = Instant.now();
        if (countActive(approval.userId(), now) >= properties.maxConnections()) {
            throw new QuotaExceededException("mcp_connections", properties.maxConnections());
        }
        String code = newValue();
        jdbc.sql("""
                INSERT INTO mcp_authorization (id, user_id, client_id, client_name, redirect_uri, code_challenge,
                    code_hash, can_publish, can_delete, created_at, expires_at)
                VALUES (:id, :user, :client, :name, :redirect, :challenge, :hash, :publish, :delete, :now, :expires)""")
                .param("id", UUID.randomUUID()).param("user", approval.userId())
                .param("client", approval.clientId()).param("name", approval.clientName())
                .param("redirect", approval.redirectUri()).param("challenge", approval.codeChallenge())
                .param("hash", RefreshTokenService.hash(code))
                .param("publish", approval.publish()).param("delete", approval.delete())
                .param("now", Timestamp.from(now)).param("expires", Timestamp.from(now.plus(properties.codeTtl())))
                .update();
        return code;
    }

    /**
     * Cambia un código por una conexión nueva. Vacío si no vale, sin decir por qué. Uno ya usado
     * lo ha visto alguien más: revoca la conexión que salió de él, aunque el resto no cuadre.
     */
    @Transactional
    Optional<Issued> redeem(String value, String clientId, String redirectUri, String codeVerifier) {
        String hash = RefreshTokenService.hash(value);
        Optional<UUID> userId = jdbc.sql("SELECT user_id FROM mcp_authorization WHERE code_hash = :hash")
                .param("hash", hash).query(UUID.class).optional();
        if (userId.isEmpty() || !lockAccount(userId.get())) {
            return Optional.empty();
        }
        Instant now = Instant.now();
        // Otra vez, ya con la cuenta bloqueada: han podido gastarlo o anularlo entretanto.
        Optional<Code> found = jdbc.sql("SELECT * FROM mcp_authorization WHERE code_hash = :hash")
                .param("hash", hash).query(McpConnections::code).optional();
        if (found.isEmpty()) {
            return Optional.empty();
        }
        Code code = found.get();
        if (code.connectionId() != null) {
            log.warn("Código de autorización repetido: se revoca la conexión {}", code.connectionId());
            revoke(code.connectionId(), now);
            return Optional.empty();
        }
        if (!code.expiresAt().isAfter(now) || !code.clientId().equals(clientId)
                || !code.redirectUri().equals(redirectUri) || !matches(codeVerifier, code.codeChallenge())
                || countActive(userId.get(), now) >= properties.maxConnections()) {
            return Optional.empty();
        }
        UUID connectionId = UUID.randomUUID();
        Instant expiresAt = now.plus(properties.connectionTtl());
        jdbc.sql("""
                INSERT INTO mcp_connection (id, user_id, client_id, client_name, can_publish, can_delete, created_at,
                    expires_at)
                VALUES (:id, :user, :client, :name, :publish, :delete, :now, :expires)""")
                .param("id", connectionId).param("user", userId.get())
                .param("client", code.clientId()).param("name", code.clientName())
                .param("publish", code.publish()).param("delete", code.delete())
                .param("now", Timestamp.from(now)).param("expires", Timestamp.from(expiresAt)).update();
        Issued issued = issue(connectionId, expiresAt, code.publish(), code.delete(), now);
        jdbc.sql("UPDATE mcp_authorization SET connection_id = :connection WHERE id = :id")
                .param("connection", connectionId).param("id", code.id()).update();
        return Optional.of(issued);
    }

    /**
     * Cambia un refresh por otro y da un token de acceso nuevo. Vacío si no vale. Repetir uno ya
     * cambiado revoca la conexión, salvo en el margen de un reintento.
     */
    @Transactional
    Optional<Issued> rotate(String value, String clientId) {
        String hash = RefreshTokenService.hash(value);
        Optional<UUID> userId = ownerOf(hash);
        if (userId.isEmpty() || !lockAccount(userId.get())) {
            return Optional.empty();
        }
        Instant now = Instant.now();
        Optional<Refresh> found = jdbc.sql("""
                SELECT t.id, t.expires_at, t.rotated_at, c.id AS connection_id, c.client_id, c.can_publish,
                    c.can_delete, c.expires_at AS connection_expires_at, c.revoked_at IS NOT NULL AS revoked
                FROM mcp_token t JOIN mcp_connection c ON c.id = t.connection_id
                WHERE t.token_hash = :hash AND t.kind = 'REFRESH'""")
                .param("hash", hash).query(McpConnections::refresh).optional();
        if (found.isEmpty() || found.get().revoked()) {
            return Optional.empty();
        }
        Refresh refresh = found.get();
        if (refresh.rotatedAt() != null) {
            if (!refresh.rotatedAt().isAfter(now.minus(properties.reuseGrace()))) {
                log.warn("Refresh de MCP repetido: se revoca la conexión {}", refresh.connectionId());
                revoke(refresh.connectionId(), now);
            }
            return Optional.empty();
        }
        if (!refresh.expiresAt().isAfter(now) || !refresh.clientId().equals(clientId)) {
            return Optional.empty();
        }
        Issued issued = issue(refresh.connectionId(), refresh.connectionExpiresAt(), refresh.publish(),
                refresh.delete(), now);
        jdbc.sql("UPDATE mcp_token SET rotated_at = :now WHERE id = :id")
                .param("now", Timestamp.from(now)).param("id", refresh.id()).update();
        return Optional.of(issued);
    }

    /** De quién es un token de acceso, si sigue valiendo él, su conexión y su cuenta. */
    Optional<Access> authenticate(String value) {
        return jdbc.sql("""
                SELECT c.id, c.user_id, c.can_publish, c.can_delete
                FROM mcp_token t
                JOIN mcp_connection c ON c.id = t.connection_id
                JOIN app_user u ON u.id = c.user_id
                WHERE t.token_hash = :hash AND t.kind = 'ACCESS' AND t.expires_at > :now
                    AND c.revoked_at IS NULL AND c.expires_at > :now AND u.disabled_at IS NULL""")
                .param("hash", RefreshTokenService.hash(value)).param("now", Timestamp.from(Instant.now()))
                .query((rs, i) -> new Access(rs.getObject("id", UUID.class), rs.getObject("user_id", UUID.class),
                        rs.getBoolean("can_publish"), rs.getBoolean("can_delete")))
                .optional();
    }

    /** Las conexiones que siguen sirviendo, la más reciente primero. */
    List<Connection> list(UUID userId) {
        return jdbc.sql("SELECT c.* FROM mcp_connection c WHERE c.user_id = :user AND " + ACTIVE
                        + " ORDER BY c.created_at DESC, c.id")
                .param("user", userId).param("now", Timestamp.from(Instant.now()))
                .query((rs, i) -> new Connection(rs.getObject("id", UUID.class), rs.getString("client_id"),
                        rs.getString("client_name"), rs.getBoolean("can_publish"), rs.getBoolean("can_delete"),
                        instant(rs, "created_at"), instant(rs, "last_used_at"), instant(rs, "expires_at")))
                .list();
    }

    /** Desconecta una de las suyas. False si no existe, ya estaba revocada o es de otra persona. */
    @Transactional
    boolean disconnect(UUID userId, UUID connectionId) {
        lockAccount(userId);
        return jdbc.sql("""
                UPDATE mcp_connection SET revoked_at = :now
                WHERE id = :id AND user_id = :user AND revoked_at IS NULL""")
                .param("now", Timestamp.from(Instant.now())).param("id", connectionId).param("user", userId)
                .update() > 0;
    }

    /** Revoca la conexión de cualquiera de sus tokens, también de los caducados. */
    @Transactional
    void revokeByToken(String value) {
        String hash = RefreshTokenService.hash(value);
        ownerOf(hash).ifPresent(userId -> {
            lockAccount(userId);
            jdbc.sql("SELECT connection_id FROM mcp_token WHERE token_hash = :hash").param("hash", hash)
                    .query(UUID.class).optional().ifPresent(id -> revoke(id, Instant.now()));
        });
    }

    /** Todas las de una cuenta, y con ellas los códigos sin canjear. Va en la transacción de quien llama. */
    @Transactional
    void revokeAll(UUID userId) {
        lockAccount(userId);
        jdbc.sql("UPDATE mcp_connection SET revoked_at = :now WHERE user_id = :user AND revoked_at IS NULL")
                .param("now", Timestamp.from(Instant.now())).param("user", userId).update();
        jdbc.sql("DELETE FROM mcp_authorization WHERE user_id = :user").param("user", userId).update();
    }

    /**
     * Lo caducado no hace falta. Los refresh se quedan mientras dure su conexión, para reconocer uno
     * repetido. No bloquea la cuenta, así que se salta lo que esté usando otro en vez de esperar.
     */
    @Scheduled(cron = "0 50 4 * * *")
    @Transactional
    void purgeExpired() {
        Timestamp now = Timestamp.from(Instant.now());
        for (String expired : List.of("mcp_authorization WHERE expires_at < :now",
                "mcp_connection WHERE expires_at < :now",
                "mcp_token WHERE expires_at < :now AND kind = 'ACCESS'")) {
            String table = expired.substring(0, expired.indexOf(' '));
            jdbc.sql("DELETE FROM " + table + " WHERE id IN (SELECT id FROM " + expired + " FOR UPDATE SKIP LOCKED)")
                    .param("now", now).update();
        }
    }

    /**
     * Bloquea la cuenta y dice si sigue activa. NO KEY UPDATE choca consigo mismo y con borrarla o
     * desactivarla, pero deja pasar a quien solo necesita que exista (crear un viaje o una sesión).
     */
    private boolean lockAccount(UUID userId) {
        return jdbc.sql("SELECT disabled_at IS NULL FROM app_user WHERE id = :id FOR NO KEY UPDATE")
                .param("id", userId).query(Boolean.class).optional().orElse(false);
    }

    private Optional<UUID> ownerOf(String tokenHash) {
        return jdbc.sql("""
                SELECT c.user_id FROM mcp_token t JOIN mcp_connection c ON c.id = t.connection_id
                WHERE t.token_hash = :hash""").param("hash", tokenHash).query(UUID.class).optional();
    }

    private int countActive(UUID userId, Instant now) {
        return jdbc.sql("SELECT count(*) FROM mcp_connection c WHERE c.user_id = :user AND " + ACTIVE)
                .param("user", userId).param("now", Timestamp.from(now)).query(Integer.class).single();
    }

    private void revoke(UUID connectionId, Instant now) {
        jdbc.sql("UPDATE mcp_connection SET revoked_at = :now WHERE id = :id AND revoked_at IS NULL")
                .param("now", Timestamp.from(now)).param("id", connectionId).update();
    }

    /** Un par nuevo de tokens, que nunca duran más que la conexión. */
    private Issued issue(UUID connectionId, Instant connectionExpiresAt, boolean publish, boolean delete, Instant now) {
        String access = newValue();
        String refresh = newValue();
        Instant accessExpiresAt = earliest(now.plus(properties.accessTtl()), connectionExpiresAt);
        insertToken(connectionId, "ACCESS", access, accessExpiresAt, now);
        insertToken(connectionId, "REFRESH", refresh, earliest(now.plus(properties.refreshTtl()), connectionExpiresAt),
                now);
        return new Issued(access, refresh, Duration.between(now, accessExpiresAt), publish, delete);
    }

    private void insertToken(UUID connectionId, String kind, String value, Instant expiresAt, Instant now) {
        jdbc.sql("""
                INSERT INTO mcp_token (id, connection_id, kind, token_hash, created_at, expires_at)
                VALUES (:id, :connection, :kind, :hash, :now, :expires)""")
                .param("id", UUID.randomUUID()).param("connection", connectionId).param("kind", kind)
                .param("hash", RefreshTokenService.hash(value)).param("now", Timestamp.from(now))
                .param("expires", Timestamp.from(expiresAt)).update();
    }

    private String newValue() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** PKCE S256 (RFC 7636). */
    private static boolean matches(String verifier, String challenge) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.UTF_8));
            String expected = Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                    challenge.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Instant earliest(Instant a, Instant b) {
        return a.isBefore(b) ? a : b;
    }

    private static Code code(ResultSet rs, int row) throws SQLException {
        return new Code(rs.getObject("id", UUID.class), rs.getString("client_id"), rs.getString("client_name"),
                rs.getString("redirect_uri"), rs.getString("code_challenge"), rs.getBoolean("can_publish"),
                rs.getBoolean("can_delete"), instant(rs, "expires_at"), rs.getObject("connection_id", UUID.class));
    }

    private static Refresh refresh(ResultSet rs, int row) throws SQLException {
        return new Refresh(rs.getObject("id", UUID.class), rs.getObject("connection_id", UUID.class),
                rs.getString("client_id"), rs.getBoolean("can_publish"), rs.getBoolean("can_delete"),
                instant(rs, "expires_at"), instant(rs, "rotated_at"), instant(rs, "connection_expires_at"),
                rs.getBoolean("revoked"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }
}
