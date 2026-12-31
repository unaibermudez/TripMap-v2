package com.unaibermudez.tripmap.platform;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.boot.security.autoconfigure.web.servlet.SecurityFilterProperties;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.UrlPathHelper;
import tools.jackson.databind.json.JsonMapper;

/**
 * Límite por IP en las rutas de autenticación y en la lectura pública. Los límites por email del
 * login los aplica {@code AuthController}, que ya tiene el cuerpo leído.
 *
 * <p>Corre antes que Spring Security: la cadena de Google contesta
 * {@code /oauth2/authorization/*} y {@code /login/oauth2/code/*} por su
 * cuenta y, detrás de ella, el límite no llegaría a aplicarse.
 *
 * <p>La IP es la de {@code getRemoteAddr()}: con {@code server.forward-headers-strategy:
 * framework} el contenedor la toma de la primera entrada de {@code X-Forwarded-For}. Solo
 * es de fiar mientras Caddy sobrescriba esa cabecera (y no añada a la del cliente) y sea lo
 * único que alcanza a la app; si no, cualquiera elige su IP y esquiva el límite. Ver
 * deploy/README.md.
 */
@Component
@Order(SecurityFilterProperties.DEFAULT_FILTER_ORDER - 1)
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
        String path = routedPath(request);
        boolean post = HttpMethod.POST.matches(request.getMethod());
        boolean get = HttpMethod.GET.matches(request.getMethod());
        String ip = request.getRemoteAddr();
        try {
            if (post && path.equals("/api/v1/auth/login")) {
                limiter.check("login-ip", ip, properties.loginIp());
            } else if (post && path.equals("/api/v1/auth/register")) {
                limiter.check("register", ip, properties.register());
            } else if (post && path.equals("/api/v1/auth/password-reset")) {
                limiter.check("password-reset-ip", ip, properties.passwordResetIp());
            } else if (post && (path.equals("/api/v1/auth/verify-email")
                    || path.equals("/api/v1/auth/password-reset/confirm"))) {
                limiter.check("email-token", ip, properties.emailToken());
            } else if (post && path.equals("/api/v1/auth/refresh")) {
                limiter.check("refresh", ip, properties.refresh());
            } else if (post && (path.equals("/oauth/token") || path.equals("/oauth/revoke"))) {
                limiter.check("mcp-oauth", ip, properties.mcpOauth());
            } else if (path.equals("/oauth/authorize")) {
                limiter.check("mcp-authorize", ip, properties.mcpAuthorize());
            } else if (path.startsWith("/oauth2/authorization/")) {
                limiter.check("oauth", ip, properties.oauth());
            } else if (path.startsWith("/login/oauth2/code/")) {
                limiter.check("oauth-callback", ip, properties.oauth());
            } else if (get && path.startsWith("/media/")) {
                limiter.check("media", ip, properties.media());
            } else if (get && isPublicRead(path)) {
                limiter.check("public-read", ip, properties.publicRead());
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

    /** La API pública y las páginas de un viaje, que también leen de la base. */
    private static boolean isPublicRead(String path) {
        return path.startsWith("/api/v1/public/") || path.startsWith("/t/") || path.startsWith("/s/");
    }

    /**
     * La ruta tal como la ve el enrutado: decodificada ({@code %6cogin} es
     * {@code login}), sin {@code ;parámetros} y con los {@code ..} y las
     * barras dobles resueltos. Con {@code getRequestURI()} se esquivaba el límite.
     */
    private static String routedPath(HttpServletRequest request) {
        return StringUtils.cleanPath(UrlPathHelper.defaultInstance.getPathWithinApplication(request));
    }
}