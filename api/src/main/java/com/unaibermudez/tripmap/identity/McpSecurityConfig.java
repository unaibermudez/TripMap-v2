package com.unaibermudez.tripmap.identity;

import com.unaibermudez.tripmap.platform.RateLimitProperties;
import com.unaibermudez.tripmap.platform.RateLimitedException;
import com.unaibermudez.tripmap.platform.RateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.security.oauth2.server.resource.authentication.BearerTokenAuthenticationToken;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.header.HeaderWriterFilter;
import tools.jackson.databind.json.JsonMapper;

/**
 * La cadena de los asistentes (ADR 0011): {@code /mcp}, {@code /oauth/**} y sus metadatos. Solo
 * entiende los tokens de {@link McpConnections}, así que un JWT de sesión o una cookie dan 401 en
 * {@code /mcp}; al revés, la API web rechaza un token de MCP porque no es un JWT.
 */
@Configuration
@EnableConfigurationProperties(McpProperties.class)
class McpSecurityConfig {

    /** De sobra para un código o un refresh. Tomcat aplica el mismo tope a lo que llega sin tamaño declarado. */
    static final int MAX_OAUTH_BYTES = 16 * 1024;

    @Bean
    @Order(2)
    SecurityFilterChain mcpSecurity(HttpSecurity http, McpProperties properties, McpConnections connections,
            JsonMapper json, RateLimiter limiter, RateLimitProperties limits) {
        SecurityProblemHandlers problems = new SecurityProblemHandlers(json, properties.resourceMetadata());
        AuthenticationManager tokens = authentication -> connections
                .authenticate(((BearerTokenAuthenticationToken) authentication).getToken())
                .map(McpAuthentication::new)
                .orElseThrow(() -> new InvalidBearerTokenException("Invalid token"));
        // Por IP solo cuentan las que no traen un token válido: tras la de un asistente hay muchas personas.
        AuthenticationEntryPoint unauthenticated = (request, response, exception) -> {
            try {
                limiter.check("mcp-unauthenticated", request.getRemoteAddr(), limits.mcpUnauthenticated());
            } catch (RateLimitedException e) {
                response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(e.getRetryAfterSeconds()));
                problems.write(request, response, HttpStatus.TOO_MANY_REQUESTS, e.getBody().getTitle(),
                        e.getBody().getDetail());
                return;
            }
            problems.commence(request, response, exception);
        };
        http
                .securityMatcher("/mcp/**", "/oauth/**", "/.well-known/oauth-protected-resource/**",
                        "/.well-known/oauth-authorization-server/**",
                        // Encendido, es de la cadena de la web; apagado, tiene que dar 404 como lo demás.
                        properties.enabled() ? "/mcp" : McpRequestController.PATH + "/**")
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .requestCache(cache -> cache.disable())
                // Ninguna de estas rutas usa cookies.
                .csrf(csrf -> csrf.disable())
                .logout(logout -> logout.disable())
                .authorizeHttpRequests(requests -> requests
                        .requestMatchers("/mcp/**").authenticated()
                        .anyRequest().permitAll())
                .oauth2ResourceServer(resourceServer -> resourceServer
                        .authenticationManagerResolver(request -> tokens)
                        // RFC 9728. Spring lo publica siempre, deducido de la petición: aquí, lo configurado.
                        .protectedResourceMetadata(metadata -> metadata.protectedResourceMetadataCustomizer(
                                builder -> builder.claims(claims -> {
                                    claims.clear();
                                    claims.put("resource", properties.resource());
                                    claims.put("resource_name", "TripMap");
                                    claims.put("authorization_servers", List.of(properties.issuer()));
                                    claims.put("bearer_methods_supported", List.of("header"));
                                    // Lo mínimo para funcionar: publicar y borrar los marca la persona.
                                    claims.put("scopes_supported", List.of("trips:write"));
                                })))
                        .authenticationEntryPoint(unauthenticated)
                        .accessDeniedHandler(problems))
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(unauthenticated)
                        .accessDeniedHandler(problems));
        if (!properties.enabled()) {
            // La cadena sigue puesta: sin ella, un GET daría la SPA y un POST un 403 de CSRF. Va al principio,
            // antes del filtro con el que Spring Security publica por su cuenta oauth-protected-resource.
            http.addFilterAfter((request, response, chain) -> problems.write((HttpServletRequest) request,
                    (HttpServletResponse) response, HttpStatus.NOT_FOUND, "No encontrado", "No existe."),
                    HeaderWriterFilter.class);
        } else {
            http.addFilterAfter((request, response, chain) -> {
                if (((HttpServletRequest) request).getRequestURI().startsWith("/oauth/")
                        && request.getContentLengthLong() > MAX_OAUTH_BYTES) {
                    problems.write((HttpServletRequest) request, (HttpServletResponse) response,
                            HttpStatus.CONTENT_TOO_LARGE, "Petición demasiado grande", "La petición pasa de 16 KB.");
                    return;
                }
                chain.doFilter(request, response);
            }, HeaderWriterFilter.class);
        }
        return http.build();
    }
}
