package com.unaibermudez.tripmap.platform;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

/**
 * Límite por IP en las rutas de autenticación. El límite por email del login
 * lo aplica {@code AuthController}, que ya tiene el cuerpo leído.
 *
 * <p>La IP es la última de {@code X-Forwarded-For}: la que añade Caddy, que es
 * el único proxy de confianza. Se asume que la app no publica puertos fuera
 * de la red de compose; si se pudiera llegar a ella directamente, el cliente
 * podría falsear la cabecera.
 */
@Component
class RateLimitFilter extends OncePerRequestFilter {

    private final RateLimiter limiter;
    private final RateLimitProperties properties;
    private final JsonMapper json;

    RateLimitFilter(RateLimiter limiter, RateLimitProperties properties, JsonMapper json) {
        this.limiter = limiter;
        this.properties = properties;
        this.json = json;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI();
        boolean post = HttpMethod.POST.matches(request.getMethod());
        try {
            if (post && path.equals("/api/v1/auth/login")) {
                limiter.check("login-ip", clientIp(request), properties.loginIp());
            } else if (post && path.equals("/api/v1/auth/register")) {
                limiter.check("register", clientIp(request), properties.register());
            } else if (post && path.equals("/api/v1/auth/refresh")) {
                limiter.check("refresh", clientIp(request), properties.refresh());
            } else if (path.startsWith("/oauth2/authorization/")) {
                limiter.check("oauth", clientIp(request), properties.oauth());
            }
        } catch (RateLimitedException e) {
            response.setStatus(e.getStatusCode().value());
            response.setHeader("Retry-After", Long.toString(e.getRetryAfterSeconds()));
            response.setContentType("application/problem+json");
            var problem = e.getBody();
            problem.setInstance(java.net.URI.create(path));
            json.writeValue(response.getOutputStream(), problem);
            return;
        }
        chain.doFilter(request, response);
    }

    private static String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            String[] hops = forwarded.split(",");
            return hops[hops.length - 1].strip();
        }
        return request.getRemoteAddr();
    }
}
