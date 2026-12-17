package com.unaibermudez.tripmap.identity;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.http.server.PathContainer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwtClaimNames;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtIssuerValidator;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;
import tools.jackson.databind.json.JsonMapper;

/**
 * La API es stateless: cada petición se autentica con el JWT de acceso en
 * {@code Authorization: Bearer}. Lo que no es {@code /api/**} (la SPA, las
 * páginas con OG, actuator y Swagger) queda abierto.
 */
@Configuration
@EnableConfigurationProperties({JwtProperties.class, RefreshTokenProperties.class, RegistrationProperties.class,
        GoogleProperties.class, MailProperties.class})
class SecurityConfig {

    /** Las rutas de la API que no piden token. */
    static final List<String> PUBLIC_API = List.of("/api/v1/auth/**", "/api/v1/public/**");

    static final String ROLES_CLAIM = "roles";

    private static final List<PathPattern> PUBLIC_API_PATTERNS =
            PUBLIC_API.stream().map(PathPatternParser.defaultInstance::parse).toList();

    @Bean
    SecurityFilterChain apiSecurity(HttpSecurity http, JsonMapper json) {
        SecurityProblemHandlers problems = new SecurityProblemHandlers(json);
        http
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                // Sin cookies de sesión no hay CSRF en /api/**: el token va en una cabecera que
                // otro origen no puede poner. El refresh en cookie lo cubren SameSite=Strict y la
                // cabecera X-Requested-With que exige AuthController (ADR 0004).
                .csrf(csrf -> csrf.ignoringRequestMatchers("/api/**"))
                .logout(logout -> logout.disable())
                .authorizeHttpRequests(requests -> requests
                        .requestMatchers(PUBLIC_API.toArray(String[]::new)).permitAll()
                        .requestMatchers("/api/v1/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/**").authenticated()
                        // La SPA, /t/{slug}, /actuator/health, /swagger-ui y /v3/api-docs.
                        .anyRequest().permitAll())
                .oauth2ResourceServer(resourceServer -> resourceServer
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(authenticationConverter()))
                        .authenticationEntryPoint(problems)
                        .accessDeniedHandler(problems))
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(problems)
                        .accessDeniedHandler(problems));
        return http.build();
    }

    /** Lo mismo que el filtro de arriba, para marcar en OpenAPI qué operaciones piden token. */
    static boolean requiresAuthentication(String path) {
        PathContainer container = PathContainer.parsePath(path);
        return path.startsWith("/api/") && PUBLIC_API_PATTERNS.stream().noneMatch(p -> p.matches(container));
    }

    /**
     * Argon2id con los parámetros mínimos de OWASP (19 MiB, 2 iteraciones, 1
     * hilo), algo por encima de {@code defaultsForSpringSecurity_v5_8()}
     * (16 MiB).
     */
    @Bean
    PasswordEncoder passwordEncoder() {
        return new Argon2PasswordEncoder(16, 32, 1, 19 * 1024, 2);
    }

    @Bean
    JwtKeys jwtKeys(JwtProperties properties, Environment environment) {
        return JwtKeys.load(properties, environment);
    }

    @Bean
    JwtEncoder jwtEncoder(JwtKeys keys) {
        RSAKey jwk = new RSAKey.Builder(keys.publicKey()).privateKey(keys.privateKey()).keyID(keys.keyId()).build();
        return new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(jwk)));
    }

    @Bean
    JwtDecoder jwtDecoder(JwtKeys keys, JwtProperties properties) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withPublicKey(keys.publicKey())
                .signatureAlgorithm(SignatureAlgorithm.RS256)
                .build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                new JwtTimestampValidator(Duration.ofSeconds(30)),
                new JwtIssuerValidator(properties.issuer()),
                new JwtClaimValidator<Instant>(JwtClaimNames.EXP, Objects::nonNull),
                new JwtClaimValidator<String>(JwtClaimNames.SUB, Objects::nonNull)));
        return decoder;
    }

    private static JwtAuthenticationConverter authenticationConverter() {
        JwtGrantedAuthoritiesConverter authorities = new JwtGrantedAuthoritiesConverter();
        authorities.setAuthoritiesClaimName(ROLES_CLAIM);
        authorities.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(authorities);
        return converter;
    }
}
