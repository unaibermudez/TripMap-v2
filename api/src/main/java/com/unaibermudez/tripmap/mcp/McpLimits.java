package com.unaibermudez.tripmap.mcp;

import com.unaibermudez.tripmap.identity.McpCallers.Caller;
import com.unaibermudez.tripmap.identity.McpScope;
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
    /**
     * El hueco se ocupa antes de leer el cuerpo, para que los que se leen a la vez también tengan tope. Sin este
     * otro, una cuenta con varias conexiones lentas los ocuparía todos.
     */
    static final int PER_ACCOUNT = 4;
    static final int TOTAL = 8;

    private final RateLimiter limiter;
    private final RateLimitProperties properties;
    /** Las que están en curso de cada conexión y de cada cuenta. */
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
        occupy(caller);
        try {
            limiter.check("mcp-connection", connection.toString(), properties.mcpConnection());
            limiter.check("mcp-account", caller.userId().toString(), properties.mcpAccount());
            limiter.check("mcp-account-day", caller.userId().toString(), properties.mcpAccountDay());
        } catch (RuntimeException e) {
            release(caller);
            throw e;
        }
        return () -> release(caller);
    }

    /** Un cambio más de la cuenta, venga de la conexión que venga. Los de quién ve un viaje, además, por día. */
    void checkWrite(Caller caller, McpScope scope) {
        limiter.check("mcp-writes", caller.userId().toString(), properties.mcpWrites());
        if (scope == McpScope.PUBLISH) {
            limiter.check("mcp-publish-day", caller.userId().toString(), properties.mcpPublishDay());
        }
    }

    private synchronized void occupy(Caller caller) {
        if (running.getOrDefault(caller.connectionId(), 0) >= PER_CONNECTION
                || running.getOrDefault(caller.userId(), 0) >= PER_ACCOUNT || total >= TOTAL) {
            throw new RateLimitedException(1);
        }
        running.merge(caller.connectionId(), 1, Integer::sum);
        running.merge(caller.userId(), 1, Integer::sum);
        total++;
    }

    private synchronized void release(Caller caller) {
        running.computeIfPresent(caller.connectionId(), (id, own) -> own == 1 ? null : own - 1);
        running.computeIfPresent(caller.userId(), (id, own) -> own == 1 ? null : own - 1);
        total--;
    }
}
