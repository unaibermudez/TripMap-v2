package com.unaibermudez.tripmap.identity;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.server.resource.web.BearerTokenAuthenticationEntryPoint;
import org.springframework.security.oauth2.server.resource.web.access.BearerTokenAccessDeniedHandler;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import tools.jackson.databind.json.JsonMapper;

/**
 * Los 401 y 403 de Spring Security como ProblemDetail, igual que el resto de
 * errores de la API. Los manejadores de Bearer ponen el estado y la cabecera
 * {@code WWW-Authenticate} (RFC 6750); aquí solo se añade el cuerpo.
 */
class SecurityProblemHandlers implements AuthenticationEntryPoint, AccessDeniedHandler {

    private final BearerTokenAuthenticationEntryPoint bearerEntryPoint = new BearerTokenAuthenticationEntryPoint();
    private final AccessDeniedHandler bearerAccessDenied = new BearerTokenAccessDeniedHandler();
    private final JsonMapper json;

    SecurityProblemHandlers(JsonMapper json) {
        this.json = json;
    }

    /** Con la dirección de sus metadatos (RFC 9728) fija, en vez de deducida de la petición. */
    SecurityProblemHandlers(JsonMapper json, String resourceMetadata) {
        this(json);
        bearerEntryPoint.setResourceMetadataParameterResolver(request -> resourceMetadata);
    }

    @Override
    public void commence(HttpServletRequest request, HttpServletResponse response, AuthenticationException exception)
            throws IOException, ServletException {
        bearerEntryPoint.commence(request, response, exception);
        // Distinguir el token caducado o inválido de su ausencia permite al cliente decidir si renueva.
        String detail = exception instanceof OAuth2AuthenticationException
                ? "El token de acceso no es válido o ha caducado."
                : "Hace falta un token de acceso.";
        write(request, response, HttpStatus.UNAUTHORIZED, "No autenticado", detail);
    }

    @Override
    public void handle(HttpServletRequest request, HttpServletResponse response, AccessDeniedException exception)
            throws IOException, ServletException {
        bearerAccessDenied.handle(request, response, exception);
        write(request, response, HttpStatus.FORBIDDEN, "Prohibido", "No tienes permiso para esta operación.");
    }

    void write(HttpServletRequest request, HttpServletResponse response, HttpStatus status, String title,
            String detail) throws IOException {
        Map<String, Object> problem = new LinkedHashMap<>();
        problem.put("type", "about:blank");
        problem.put("title", title);
        problem.put("status", status.value());
        problem.put("detail", detail);
        problem.put("instance", request.getRequestURI());
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        json.writeValue(response.getOutputStream(), problem);
    }
}
