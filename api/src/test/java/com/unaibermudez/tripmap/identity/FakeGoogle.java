package com.unaibermudez.tripmap.identity;

import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.verification.LoggedRequest;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import tools.jackson.databind.json.JsonMapper;

/**
 * Un proveedor OIDC simulado con WireMock: descubrimiento, JWKS, token y
 * userinfo, con un {@code id_token} firmado RS256 con una clave de test. Uno
 * para toda la ejecución; cada login cambia los stubs de token y userinfo.
 */
public final class FakeGoogle {

    public static final String CLIENT_ID = "test-client";
    public static final String CLIENT_SECRET = "test-secret";

    private static FakeGoogle instance;

    private final WireMockServer server = new WireMockServer(options().dynamicPort());
    private final JsonMapper json = JsonMapper.builder().build();
    private final RSAKey key;

    private FakeGoogle() {
        try {
            key = new RSAKeyGenerator(2048).keyID("fake-google").generate();
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
        server.start();
        String issuer = issuer();
        server.stubFor(get(urlEqualTo("/.well-known/openid-configuration")).willReturn(okJson(json.writeValueAsString(
                Map.of("issuer", issuer,
                        "authorization_endpoint", issuer + "/authorize",
                        "token_endpoint", issuer + "/token",
                        "jwks_uri", issuer + "/jwks",
                        "userinfo_endpoint", issuer + "/userinfo",
                        "response_types_supported", List.of("code"),
                        "subject_types_supported", List.of("public"),
                        "id_token_signing_alg_values_supported", List.of("RS256"),
                        "token_endpoint_auth_methods_supported", List.of("client_secret_basic"),
                        "code_challenge_methods_supported", List.of("S256"))))));
        server.stubFor(get(urlEqualTo("/jwks")).willReturn(okJson(new JWKSet(key.toPublicJWK()).toString())));
    }

    public static synchronized FakeGoogle instance() {
        if (instance == null) {
            instance = new FakeGoogle();
        }
        return instance;
    }

    public String issuer() {
        return "http://localhost:" + server.port();
    }

    /**
     * Lo que responderá Google al canjear el código: un {@code id_token} con
     * el {@code nonce} de la petición de autorización y estos datos.
     */
    public void willAuthenticate(String nonce, String subject, String email, boolean emailVerified) {
        Map<String, Object> userInfo = Map.of("sub", subject, "email", email, "email_verified", emailVerified,
                "name", "Persona de prueba");
        server.stubFor(post(urlPathEqualTo("/token")).willReturn(okJson(json.writeValueAsString(Map.of(
                "access_token", "google-access-token",
                "token_type", "Bearer",
                "expires_in", 3600,
                "scope", "openid email profile",
                "id_token", idToken(nonce, subject, email, emailVerified))))));
        server.stubFor(get(urlPathEqualTo("/userinfo")).willReturn(okJson(json.writeValueAsString(userInfo))));
    }

    LoggedRequest lastTokenRequest() {
        List<LoggedRequest> requests = server.findAll(postRequestedFor(urlPathEqualTo("/token")));
        return requests.getLast();
    }

    private String idToken(String nonce, String subject, String email, boolean emailVerified) {
        Instant now = Instant.now();
        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .issuer(issuer())
                .subject(subject)
                .audience(CLIENT_ID)
                .claim("azp", CLIENT_ID)
                .issueTime(Date.from(now))
                .expirationTime(Date.from(now.plusSeconds(3600)))
                .claim("nonce", nonce)
                .claim("email", email)
                .claim("email_verified", emailVerified)
                .build();
        SignedJWT jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.getKeyID()).build(), claims);
        try {
            jwt.sign(new RSASSASigner(key));
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
        return jwt.serialize();
    }
}
