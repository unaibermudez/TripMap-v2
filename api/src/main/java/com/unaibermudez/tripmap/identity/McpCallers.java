package com.unaibermudez.tripmap.identity;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** El asistente que hace la petición en curso, para el módulo {@code mcp}. */
@Service
public class McpCallers {

    public record Caller(UUID connectionId, UUID userId, Set<McpScope> scopes) {
    }

    private final JdbcClient jdbc;

    McpCallers(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Caller current() {
        if (!(SecurityContextHolder.getContext().getAuthentication() instanceof McpAuthentication mcp)) {
            throw new AuthenticationCredentialsNotFoundException("No hay un asistente autenticado");
        }
        McpConnections.Access access = mcp.getPrincipal();
        Set<McpScope> scopes = EnumSet.of(McpScope.WRITE);
        if (access.publish()) {
            scopes.add(McpScope.PUBLISH);
        }
        if (access.delete()) {
            scopes.add(McpScope.DELETE);
        }
        return new Caller(access.connectionId(), access.userId(), scopes);
    }

    /**
     * Apunta el último uso de la conexión, en su propia transacción: dentro de la de una herramienta
     * bloquearía la conexión antes que la cuenta, al revés que {@link McpConnections}.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void markUsed(Caller caller) {
        jdbc.sql("UPDATE mcp_connection SET last_used_at = :now WHERE id = :id")
                .param("now", Timestamp.from(Instant.now())).param("id", caller.connectionId()).update();
    }
}
