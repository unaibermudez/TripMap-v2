package com.unaibermudez.tripmap.identity;

import java.util.List;
import java.util.UUID;
import org.springframework.security.authentication.AbstractAuthenticationToken;

/** Una petición de un asistente conectado: la cuenta y los permisos de su conexión, sin ningún rol. */
class McpAuthentication extends AbstractAuthenticationToken {

    private final transient McpConnections.Access access;

    McpAuthentication(McpConnections.Access access) {
        super(List.of());
        this.access = access;
        setAuthenticated(true);
    }

    UUID userId() {
        return access.userId();
    }

    @Override
    public McpConnections.Access getPrincipal() {
        return access;
    }

    @Override
    public Object getCredentials() {
        return null;
    }

    @Override
    public String getName() {
        return access.userId().toString();
    }
}
