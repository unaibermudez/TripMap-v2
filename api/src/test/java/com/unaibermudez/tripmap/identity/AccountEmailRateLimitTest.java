package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Límites de peticiones de la recuperación de la cuenta, con cubos pequeños para agotarlos. */
@SpringBootTest(properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.password-reset-ip.capacity=3", "tripmap.rate-limit.password-reset-ip.period=1h",
        "tripmap.rate-limit.password-reset-email.capacity=2", "tripmap.rate-limit.password-reset-email.period=1h",
        "tripmap.rate-limit.email-token.capacity=2", "tripmap.rate-limit.email-token.period=1h",
        "tripmap.rate-limit.verification-resend.capacity=2", "tripmap.rate-limit.verification-resend.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AccountEmailRateLimitTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Test
    void resetRequestsAreLimitedPerEmailWhetherTheAccountExistsOrNot() {
        String existing = user();
        String unknown = RateLimitTest.email();
        for (String email : List.of(existing, unknown)) {
            assertThat(requestReset(RateLimitTest.newIp(), email)).hasStatus(HttpStatus.ACCEPTED);
            assertThat(requestReset(RateLimitTest.newIp(), email)).hasStatus(HttpStatus.ACCEPTED);
            assertRateLimited(requestReset(RateLimitTest.newIp(), email));
            assertRateLimited(requestReset(RateLimitTest.newIp(), email.toUpperCase()));
        }
    }

    @Test
    void resetRequestsAreLimitedPerIp() {
        String ip = RateLimitTest.newIp();
        for (int i = 0; i < 3; i++) {
            assertThat(requestReset(ip, RateLimitTest.email())).hasStatus(HttpStatus.ACCEPTED);
        }
        assertRateLimited(requestReset(ip, RateLimitTest.email()));
        assertThat(requestReset(RateLimitTest.newIp(), RateLimitTest.email())).hasStatus(HttpStatus.ACCEPTED);
    }

    @Test
    void usingEmailTokensIsLimitedPerIp() {
        String ip = RateLimitTest.newIp();
        assertThat(post(ip, "/api/v1/auth/verify-email", "{\"token\":\"" + "a".repeat(43) + "\"}"))
                .hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(post(ip, "/api/v1/auth/password-reset/confirm",
                "{\"token\":\"" + "a".repeat(43) + "\",\"password\":\"una contraseña larga\"}"))
                .hasStatus(HttpStatus.BAD_REQUEST);
        // Verificar y restablecer comparten el cubo: probar tokens en uno no da intentos en el otro.
        assertRateLimited(post(ip, "/api/v1/auth/verify-email", "{\"token\":\"" + "b".repeat(43) + "\"}"));
        assertRateLimited(post(ip, "/api/v1/auth/password-reset/confirm",
                "{\"token\":\"" + "b".repeat(43) + "\",\"password\":\"una contraseña larga\"}"));
    }

    @Test
    void resendingTheVerificationIsLimitedPerUser() {
        String first = token(userId());
        String second = token(userId());
        assertThat(resend(first)).hasStatus(HttpStatus.ACCEPTED);
        assertThat(resend(first)).hasStatus(HttpStatus.ACCEPTED);
        assertRateLimited(resend(first));
        assertThat(resend(second)).hasStatus(HttpStatus.ACCEPTED);
    }

    private static void assertRateLimited(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.TOO_MANY_REQUESTS).bodyJson().extractingPath("$.type")
                .isEqualTo("urn:tripmap:problem:rate-limited");
        assertThat(Long.parseLong(result.getResponse().getHeader(HttpHeaders.RETRY_AFTER))).isBetween(1L, 3600L);
    }

    private MvcTestResult requestReset(String ip, String email) {
        return post(ip, "/api/v1/auth/password-reset", "{\"email\":\"" + email + "\"}");
    }

    private MvcTestResult resend(String token) {
        return mvc.post().uri("/api/v1/me/verify-email").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .exchange();
    }

    private MvcTestResult post(String ip, String path, String body) {
        return mvc.post().uri(path).with(from(ip)).contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private static RequestPostProcessor from(String ip) {
        return request -> {
            request.setRemoteAddr(ip);
            return request;
        };
    }

    private String user() {
        String email = RateLimitTest.email();
        jdbc.update("INSERT INTO app_user (id, email, password_hash, role) VALUES (?, ?, 'x', 'USER')",
                UUID.randomUUID(), email);
        return email;
    }

    private UUID userId() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, "u-" + id + "@example.com");
        return id;
    }

    private String token(UUID userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
