package com.unaibermudez.tripmap.identity;

import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Component;

/**
 * Abre, renueva y cierra la sesión de un usuario, entre por contraseña o (más
 * adelante) por Google: así el resto de la API no sabe cómo entró. La sesión
 * es el token de acceso en la respuesta y el refresh en la cookie
 * {@value #COOKIE}.
 */
@Component
class SessionIssuer {

    static final String COOKIE = "tripmap_refresh";
    static final String COOKIE_PATH = "/api/v1/auth";

    private final JwtEncoder encoder;
    private final JwtKeys keys;
    private final JwtProperties properties;
    private final RefreshTokenService refreshTokens;

    SessionIssuer(JwtEncoder encoder, JwtKeys keys, JwtProperties properties, RefreshTokenService refreshTokens) {
        this.encoder = encoder;
        this.keys = keys;
        this.properties = properties;
        this.refreshTokens = refreshTokens;
    }

    /** Abre una sesión nueva: una familia de refresh nueva y su cookie. */
    AccessTokenResponse issue(AppUser user, HttpServletResponse response) {
        setCookie(response, refreshTokens.startFamily(user.getId()));
        return accessToken(user);
    }

    /**
     * Rota el refresh de la cookie y emite un token de acceso nuevo. Sin
     * cookie no hay sesión que renovar y devuelve vacío: es el caso de
     * cualquier visitante, no un error. Con una cookie que no vale lanza
     * {@link InvalidRefreshTokenException}.
     */
    Optional<AccessTokenResponse> refresh(String cookieValue, HttpServletResponse response) {
        if (cookieValue == null || cookieValue.isBlank()) {
            return Optional.empty();
        }
        return Optional.of(switch (refreshTokens.rotate(cookieValue)) {
            case RefreshTokenService.Rotated(AppUser user, RefreshTokenService.Issued token) -> {
                setCookie(response, token);
                yield accessToken(user);
            }
            case RefreshTokenService.Rejected(boolean clearCookie) -> throw new InvalidRefreshTokenException(clearCookie);
        });
    }

    void close(String cookieValue, HttpServletResponse response) {
        if (cookieValue != null && !cookieValue.isBlank()) {
            refreshTokens.revokeFamily(cookieValue);
        }
        clearCookie(response);
    }

    static void clearCookie(HttpServletResponse response) {
        response.addHeader(HttpHeaders.SET_COOKIE, cookie("", Duration.ZERO).toString());
    }

    private static void setCookie(HttpServletResponse response, RefreshTokenService.Issued token) {
        response.addHeader(HttpHeaders.SET_COOKIE, cookie(token.value(), token.maxAge()).toString());
    }

    private static ResponseCookie cookie(String value, Duration maxAge) {
        return ResponseCookie.from(COOKIE, value)
                .httpOnly(true)
                .secure(true)
                .sameSite("Strict")
                .path(COOKIE_PATH)
                .maxAge(maxAge)
                .build();
    }

    private AccessTokenResponse accessToken(AppUser user) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(properties.issuer())
                .subject(user.getId().toString())
                .issuedAt(now)
                .expiresAt(now.plus(properties.accessTokenTtl()))
                .id(UUID.randomUUID().toString())
                .claim(SecurityConfig.ROLES_CLAIM, List.of(user.getRole().name()))
                .build();
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).keyId(keys.keyId()).build();
        String token = encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
        return AccessTokenResponse.bearer(token, properties.accessTokenTtl().toSeconds());
    }

    /** {@code clearCookie}: si la respuesta tiene que borrar la cookie (ver {@link RefreshTokenService.Rejected}). */
    static class InvalidRefreshTokenException extends RuntimeException {

        private final boolean clearCookie;

        InvalidRefreshTokenException(boolean clearCookie) {
            super("La sesión no es válida o ha caducado. Vuelve a entrar.", null, false, false);
            this.clearCookie = clearCookie;
        }

        boolean clearCookie() {
            return clearCookie;
        }
    }
}
