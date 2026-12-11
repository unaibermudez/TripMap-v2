package com.unaibermudez.tripmap.identity;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Condition;
import org.springframework.context.annotation.ConditionContext;
import org.springframework.context.annotation.Conditional;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.core.type.AnnotatedTypeMetadata;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.ClientRegistrations;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.util.StringUtils;

/**
 * Acceso con Google (OIDC, flujo de código con PKCE) hecho por el servidor
 * (ADR 0005). Solo existe si hay {@code tripmap.google.client-id}; sin él no
 * hay cliente ni cadena, y {@code /oauth2/authorization/google} da 404.
 */
@Configuration
@Conditional(GoogleLoginConfig.Enabled.class)
class GoogleLoginConfig {

    static final String REGISTRATION_ID = "google";

    private static final Logger log = LoggerFactory.getLogger(GoogleLoginConfig.class);

    /**
     * Va antes que la cadena de la API y solo cubre el baile OAuth. Aquí sí
     * hay sesión HTTP: Spring guarda en ella {@code state}, {@code nonce} y el
     * verificador PKCE entre la ida a Google y la vuelta. El manejador la
     * invalida al terminar y la autenticación no se guarda en ella.
     */
    @Bean
    @Order(1)
    SecurityFilterChain googleLoginSecurity(HttpSecurity http, ClientRegistrationRepository clients,
            GoogleAccountService accounts, SessionIssuer sessions) {
        GoogleLoginHandler handler = new GoogleLoginHandler(accounts, sessions);
        http
                .securityMatcher("/oauth2/**", "/login/oauth2/**")
                .authorizeHttpRequests(requests -> requests.anyRequest().permitAll())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.IF_REQUIRED))
                .securityContext(context -> context.securityContextRepository(
                        new RequestAttributeSecurityContextRepository()))
                .requestCache(cache -> cache.disable())
                // Las dos rutas son GET; la vuelta la protege el parámetro state.
                .csrf(csrf -> csrf.disable())
                .logout(logout -> logout.disable())
                .oauth2Login(login -> login
                        .clientRegistrationRepository(clients)
                        .authorizedClientRepository(new DiscardingAuthorizedClientRepository())
                        .successHandler(handler)
                        .failureHandler(handler));
        return http.build();
    }

    @Bean
    ClientRegistrationRepository googleClientRegistration(GoogleProperties properties) {
        return new LazyGoogleRegistration(properties);
    }

    /**
     * La configuración de Google se descubre en el primer acceso y no al
     * arrancar: si Google no responde en ese momento, la API arranca igual y
     * solo falla (y se reintenta) el acceso con Google.
     */
    static class LazyGoogleRegistration implements ClientRegistrationRepository {

        private final GoogleProperties properties;
        private volatile ClientRegistration registration;

        LazyGoogleRegistration(GoogleProperties properties) {
            this.properties = properties;
        }

        @Override
        public ClientRegistration findByRegistrationId(String registrationId) {
            if (!REGISTRATION_ID.equals(registrationId)) {
                return null;
            }
            ClientRegistration found = registration;
            if (found == null) {
                synchronized (this) {
                    if (registration == null) {
                        registration = discover();
                    }
                    found = registration;
                }
            }
            return found;
        }

        private ClientRegistration discover() {
            log.info("Descubriendo la configuración OIDC de {}", properties.issuerUri());
            return ClientRegistrations.fromOidcIssuerLocation(properties.issuerUri())
                    .registrationId(REGISTRATION_ID)
                    .clientId(properties.clientId())
                    .clientSecret(properties.clientSecret())
                    .scope("openid", "email", "profile")
                    .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                    // PKCE también con cliente confidencial (RFC 9700): el secreto no protege el
                    // código si alguien lo intercepta en el navegador.
                    .clientSettings(ClientRegistration.ClientSettings.builder().requireProofKey(true).build())
                    .build();
        }
    }

    /** Los tokens de Google no se guardan: solo hacen falta para saber quién es el usuario. */
    static class DiscardingAuthorizedClientRepository implements OAuth2AuthorizedClientRepository {

        @Override
        public <T extends OAuth2AuthorizedClient> T loadAuthorizedClient(String clientRegistrationId,
                Authentication principal, HttpServletRequest request) {
            return null;
        }

        @Override
        public void saveAuthorizedClient(OAuth2AuthorizedClient authorizedClient, Authentication principal,
                HttpServletRequest request, HttpServletResponse response) {
        }

        @Override
        public void removeAuthorizedClient(String clientRegistrationId, Authentication principal,
                HttpServletRequest request, HttpServletResponse response) {
        }
    }

    static class Enabled implements Condition {

        @Override
        public boolean matches(ConditionContext context, AnnotatedTypeMetadata metadata) {
            return StringUtils.hasText(context.getEnvironment().getProperty("tripmap.google.client-id"));
        }
    }
}
