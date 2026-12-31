package com.unaibermudez.tripmap.identity;

import java.util.UUID;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

/**
 * El usuario de la petición en curso, para el resto de módulos: solo su id,
 * sin exponer cómo se autenticó.
 */
public final class CurrentUser {

    private CurrentUser() {
    }

    /**
     * El id del usuario autenticado. Si no hay ninguno lanza una
     * {@link AuthenticationCredentialsNotFoundException}, que Spring Security
     * convierte en un 401.
     */
    public static UUID id() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication instanceof JwtAuthenticationToken token) {
            return UUID.fromString(token.getToken().getSubject());
        }
        if (authentication instanceof McpAuthentication mcp) {
            return mcp.userId();
        }
        throw new AuthenticationCredentialsNotFoundException("No hay un usuario autenticado");
    }
}
