package com.unaibermudez.tripmap.identity;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Component;

/**
 * Abre la sesión de un usuario ya autenticado, entre por contraseña o (más
 * adelante) por Google: así el resto de la API no sabe cómo entró. Por ahora
 * la sesión es solo el token de acceso.
 */
@Component
class SessionIssuer {

    private final JwtEncoder encoder;
    private final JwtKeys keys;
    private final JwtProperties properties;

    SessionIssuer(JwtEncoder encoder, JwtKeys keys, JwtProperties properties) {
        this.encoder = encoder;
        this.keys = keys;
        this.properties = properties;
    }

    AccessTokenResponse issue(AppUser user) {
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
}
