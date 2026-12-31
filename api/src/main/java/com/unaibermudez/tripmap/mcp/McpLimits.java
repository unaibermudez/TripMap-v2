package com.unaibermudez.tripmap.mcp;

import com.unaibermudez.tripmap.identity.McpCallers.Caller;
import com.unaibermudez.tripmap.platform.RateLimitProperties;
import com.unaibermudez.tripmap.platform.RateLimitedException;
import com.unaibermudez.tripmap.platform.RateLimiter;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.stereotype.Component;

/**
 * Cuánto puede pedir un asistente (ADR 0011): por conexión y por cuenta, no por IP, porque detrás de las
 * del proveedor hay muchas personas. Y cuántas peticiones a la vez, que es lo que acota la memoria.
 */
@Component
@ConditionalOnBooleanProperty("tripmap.mcp.enabled")
class McpLimits {

    static final int PER_CONNECTION = 2;
    static final int TOTAL = 8;

    private final RateLimiter limiter;
    private final RateLimitProperties properties;
    private final Map<UUID, Integer> running = new HashMap<>();
    private int total;

    McpLimits(RateLimiter limiter, RateLimitProperties properties) {
        this.limiter = limiter;
        this.properties = properties;
    }

    /** Un sitio entre las que están en curso; se deja al cerrarlo. */
    interface Slot extends AutoCloseable {
        @Override
        void close();
    }

    /** Lanza {@link RateLimitedException} si se pasa de algún límite. */
    Slot enter(Caller caller) {
        UUID connection = caller.connectionId();
        occupy(connection);
        try {
            limiter.check("mcp-connection", connection.toString(), properties.mcpConnection());
            limiter.check("mcp-account", caller.userId().toString(), properties.mcpAccount());
            limiter.check("mcp-account-day", caller.userId().toString(), properties.mcpAccountDay());
        } catch (RuntimeException e) {
            release(connection);
            throw e;
        }
        return () -> release(connection);
    }

    private synchronized void occupy(UUID connection) {
        int own = running.getOrDefault(connection, 0);
        if (own >= PER_CONNECTION || total >= TOTAL) {
            throw new RateLimitedException(1);
        }
        running.put(connection, own + 1);
        total++;
    }

    private synchronized void release(UUID connection) {
        running.computeIfPresent(connection, (id, own) -> own == 1 ? null : own - 1);
        total--;
    }
}
