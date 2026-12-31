package com.unaibermudez.tripmap.identity;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Los asistentes conectados, en la exportación de la cuenta. También los desconectados que aún se guardan. */
@Component
class McpAccountData implements AccountDataContributor {

    private final JdbcTemplate jdbc;

    McpAccountData(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public String section() {
        return "connections";
    }

    @Override
    public Object export(UUID userId) {
        return jdbc.queryForList("""
                SELECT client_id AS "clientId", client_name AS "clientName", can_publish AS "canPublish",
                       can_delete AS "canDelete", created_at AS "createdAt", last_used_at AS "lastUsedAt",
                       expires_at AS "expiresAt", revoked_at AS "revokedAt"
                FROM mcp_connection WHERE user_id = ? ORDER BY created_at, id""", userId);
    }
}
