package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Hidden;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Canjear, renovar y revocar los tokens de MCP (ADR 0011). Lo llaman los asistentes, con el formato y
 * los errores de OAuth (RFC 6749 y 7009) y no con los de la API; por eso no sale en {@code openapi.json}.
 */
@RestController
@Hidden
class McpOAuthController {

    private final McpConnections connections;
    private final McpProperties properties;

    McpOAuthController(McpConnections connections, McpProperties properties) {
        this.connections = connections;
        this.properties = properties;
    }

    @PostMapping(path = "/oauth/token", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    Map<String, Object> token(HttpServletRequest request) {
        try {
            return issue(request);
        } catch (OAuthException e) {
            // Una petición mal hecha no emite nada, pero si trae algo ya usado también delata una copia: sin
            // el resto de datos, estas dos solo pueden revocar.
            Optional.ofNullable(request.getParameter("code"))
                    .ifPresent(code -> connections.redeem(code, null, null, null));
            Optional.ofNullable(request.getParameter("refresh_token"))
                    .ifPresent(refresh -> connections.rotate(refresh, null));
            throw e;
        }
    }

    private Map<String, Object> issue(HttpServletRequest request) {
        String grantType = required(request, "grant_type");
        Optional<McpConnections.Issued> issued = switch (grantType) {
            case "authorization_code" -> {
                requireResource(request);
                yield connections.redeem(required(request, "code"), required(request, "client_id"),
                        required(request, "redirect_uri"), required(request, "code_verifier"));
            }
            case "refresh_token" -> {
                requireResource(request);
                yield connections.rotate(required(request, "refresh_token"), required(request, "client_id"));
            }
            default -> throw new OAuthException("unsupported_grant_type", null);
        };
        McpConnections.Issued tokens = issued.orElseThrow(() -> new OAuthException("invalid_grant", null));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("access_token", tokens.accessToken());
        body.put("token_type", "Bearer");
        body.put("expires_in", tokens.expiresIn().toSeconds());
        body.put("refresh_token", tokens.refreshToken());
        body.put("scope", "trips:write" + (tokens.publish() ? " trips:publish" : "")
                + (tokens.delete() ? " trips:delete" : ""));
        return body;
    }

    /**
     * 200 aunque el token no exista. No comprueba {@code client_id}: el RFC 7009 (2.1) pide que el token sea
     * de quien lo revoca, pero un cliente público no se autentica y ese dato lo puede poner cualquiera.
     */
    @PostMapping(path = "/oauth/revoke", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    void revoke(HttpServletRequest request) {
        connections.revokeByToken(required(request, "token"));
    }

    /** La audiencia (RFC 8707): solo se emiten tokens para {@code /mcp}. */
    private void requireResource(HttpServletRequest request) {
        if (!properties.resource().equals(required(request, "resource"))) {
            throw new OAuthException("invalid_target", null);
        }
    }

    private static String required(HttpServletRequest request, String name) {
        // En la dirección, un token acabaría en los registros de cualquier proxy.
        if (request.getQueryString() != null) {
            throw new OAuthException("invalid_request", "parameters must be in the body");
        }
        String[] values = request.getParameterValues(name);
        if (values == null || values.length != 1 || values[0].isBlank()) {
            throw new OAuthException("invalid_request", name + " is required exactly once");
        }
        return values[0];
    }

    @ExceptionHandler
    ResponseEntity<Map<String, String>> onError(OAuthException e) {
        Map<String, String> body = new LinkedHashMap<>();
        body.put("error", e.code);
        if (e.getMessage() != null) {
            body.put("error_description", e.getMessage());
        }
        return ResponseEntity.badRequest().body(body);
    }

    private static class OAuthException extends RuntimeException {

        private final String code;

        OAuthException(String code, String description) {
            super(description, null, false, false);
            this.code = code;
        }
    }
}
