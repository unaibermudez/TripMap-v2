package com.unaibermudez.tripmap.identity;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Asistentes ya conectados, para los tests de otros módulos: sin pasar por el consentimiento. */
public final class McpTestTokens {

    public record Connected(UUID connectionId, UUID userId, String token) {
    }

    private McpTestTokens() {
    }

    public static Connected connect(JdbcClient jdbc, UUID userId, boolean publish, boolean delete) {
        UUID connection = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO mcp_connection (id, user_id, client_id, client_name, can_publish, can_delete, created_at,
                    expires_at)
                VALUES (:id, :user, 'https://example.com/client.json', 'Prueba', :publish, :delete, now(),
                    now() + interval '90 days')""")
                .param("id", connection).param("user", userId).param("publish", publish).param("delete", delete)
                .update();
        return new Connected(connection, userId, token(jdbc, connection, Instant.now().plusSeconds(3600)));
    }

    /** Otro token de acceso de esa conexión. */
    public static String token(JdbcClient jdbc, UUID connection, Instant expiresAt) {
        String token = "mcp-" + UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO mcp_token (id, connection_id, kind, token_hash, created_at, expires_at)
                VALUES (:id, :connection, 'ACCESS', :hash, now(), :expires)""")
                .param("id", UUID.randomUUID()).param("connection", connection)
                .param("hash", RefreshTokenService.hash(token)).param("expires", Timestamp.from(expiresAt)).update();
        return token;
    }
}
