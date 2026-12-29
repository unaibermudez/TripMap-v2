package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.unaibermudez.tripmap.RegisterBody;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AuthApiTest {

    private static final String PASSWORD = "una contraseña larga";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private JwtDecoder decoder;

    @Autowired
    private JwtKeys keys;

    @Autowired
    private JwtProperties properties;

    @Test
    void registersLogsInAndReadsMe() throws Exception {
        String email = randomEmail();
        assertThat(register("  " + email.toUpperCase() + " ", PASSWORD)).hasStatus(HttpStatus.ACCEPTED);
        assertThat(jdbc.queryForObject("SELECT email FROM app_user WHERE lower(email) = ?", String.class, email))
                .isEqualTo(email);

        MvcTestResult login = login(email.toUpperCase(), PASSWORD);
        assertThat(login).hasStatus(HttpStatus.OK);
        DocumentContext token = json(login);
        assertThat(token.<String>read("$.tokenType")).isEqualTo("Bearer");
        assertThat(token.<Integer>read("$.expiresIn")).isEqualTo(900);

        String accessToken = token.read("$.accessToken");
        Jwt jwt = decoder.decode(accessToken);
        assertThat(jwt.getHeaders()).containsEntry("alg", "RS256").containsEntry("kid", keys.keyId());
        assertThat(jwt.getClaimAsString("iss")).isEqualTo(properties.issuer());
        assertThat(jwt.getId()).isNotBlank();
        assertThat(jwt.getClaimAsStringList("roles")).containsExactly("USER");
        assertThat(Duration.between(jwt.getIssuedAt(), jwt.getExpiresAt())).isEqualTo(Duration.ofMinutes(15));

        MvcTestResult me = mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                .exchange();
        assertThat(me).hasStatus(HttpStatus.OK);
        DocumentContext body = json(me);
        assertThat(body.<String>read("$.id")).isEqualTo(jwt.getSubject());
        assertThat(body.<String>read("$.email")).isEqualTo(email);
        assertThat(body.<String>read("$.username")).startsWith("u-");
        assertThat(body.<String>read("$.displayName")).isEqualTo("Ana");
        assertThat(body.<List<String>>read("$.roles")).containsExactly("USER");
        assertThat(body.<Boolean>read("$.emailVerified")).isFalse();
        assertThat(body.<Boolean>read("$.emailVerificationRequired")).isFalse();
    }

    @Test
    void storesAnArgon2idHashAndNeverThePassword() {
        String email = randomEmail();
        register(email, PASSWORD);

        String hash = jdbc.queryForObject("SELECT password_hash FROM app_user WHERE email = ?", String.class, email);
        assertThat(hash).startsWith("$argon2id$").doesNotContain(PASSWORD);
    }

    @Test
    void registeringAnExistingEmailLooksTheSameAndKeepsThePassword() {
        String email = randomEmail();
        assertThat(register(email, PASSWORD)).hasStatus(HttpStatus.ACCEPTED);
        MvcTestResult again = register(email, "otra contraseña distinta");

        assertThat(again).hasStatus(HttpStatus.ACCEPTED);
        assertThat(again.getResponse().getContentLength()).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM app_user WHERE email = ?", Integer.class, email))
                .isEqualTo(1);
        assertThat(login(email, PASSWORD)).hasStatus(HttpStatus.OK);
        assertThat(login(email, "otra contraseña distinta")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void wrongPasswordUnknownEmailDisabledAndPasswordlessGetTheSameError() throws Exception {
        String email = randomEmail();
        register(email, PASSWORD);
        String disabled = randomEmail();
        register(disabled, PASSWORD);
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE email = ?", disabled);

        MvcTestResult wrongPassword = login(email, "no es la contraseña");
        assertThat(wrongPassword).hasStatus(HttpStatus.UNAUTHORIZED);
        String expected = wrongPassword.getResponse().getContentAsString();
        assertThat(JsonPath.<String>read(expected, "$.type")).isEqualTo("urn:tripmap:problem:invalid-credentials");

        // El autor sembrado no tiene contraseña: entra solo con Google (slice 1.3).
        for (MvcTestResult other : List.of(
                login(randomEmail(), PASSWORD), login(disabled, PASSWORD), login("autor@tripmap.local", PASSWORD))) {
            assertThat(other).hasStatus(HttpStatus.UNAUTHORIZED);
            assertThat(other.getResponse().getContentAsString()).isEqualTo(expected);
        }
    }

    @Test
    void invalidRegistrationsAreProblemDetailsWithPointers() throws Exception {
        assertViolation(register("no-es-un-email", PASSWORD), "/email", "email");
        assertViolation(register(randomEmail(), "corta"), "/password", "size");
        assertViolation(register(randomEmail(), "x".repeat(129)), "/password", "size");
        assertViolation(register("a".repeat(250) + "@b.es", PASSWORD), "/email", "size");
        assertViolation(register("   ", PASSWORD), "/email", "not-blank");

        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON).content("{"))
                .hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void acceptsTenAndOneHundredTwentyEightCharacterPasswords() {
        assertThat(register(randomEmail(), "x".repeat(10))).hasStatus(HttpStatus.ACCEPTED);
        assertThat(register(randomEmail(), "x".repeat(128))).hasStatus(HttpStatus.ACCEPTED);
    }

    @Test
    void meWithoutTokenIsA401ProblemDetail() throws Exception {
        MvcTestResult result = mvc.get().uri("/api/v1/me").exchange();

        assertThat(result).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(result.getResponse().getHeader(HttpHeaders.WWW_AUTHENTICATE)).startsWith("Bearer");
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(json(result).<Integer>read("$.status")).isEqualTo(401);
    }

    @Test
    void expiredForgedOrForeignTokensAreRejected() throws Exception {
        UUID userId = UUID.fromString("00000000-0000-0000-0000-000000000001");
        Instant now = Instant.now();
        String valid = token(encoder, properties.issuer(), userId, now, now.plusSeconds(60));
        assertThat(me(valid)).hasStatus(HttpStatus.OK);

        String expired = token(encoder, properties.issuer(), userId, now.minusSeconds(600), now.minusSeconds(60));
        String wrongIssuer = token(encoder, "https://otro.example", userId, now, now.plusSeconds(60));
        String otherKey = token(foreignEncoder(), properties.issuer(), userId, now, now.plusSeconds(60));
        for (String token : List.of(expired, wrongIssuer, otherKey, "no.es.un-jwt")) {
            MvcTestResult result = me(token);
            assertThat(result).hasStatus(HttpStatus.UNAUTHORIZED);
            assertThat(result.getResponse().getHeader(HttpHeaders.WWW_AUTHENTICATE)).contains("invalid_token");
            assertThat(json(result).<String>read("$.detail")).contains("caducado");
        }
    }

    @Test
    void toleratesThirtySecondsOfClockSkew() {
        UUID userId = UUID.fromString("00000000-0000-0000-0000-000000000001");
        Instant now = Instant.now();
        String justExpired = token(encoder, properties.issuer(), userId, now.minusSeconds(600), now.minusSeconds(10));

        assertThat(me(justExpired)).hasStatus(HttpStatus.OK);
    }

    @Test
    void publicRoutesStayPublic() {
        assertThat(mvc.get().uri("/api/v1/public/trips/islandia-2026")).hasStatus(HttpStatus.OK);
        assertThat(mvc.get().uri("/t/islandia-2026")).hasStatus(HttpStatus.OK);
        assertThat(mvc.get().uri("/actuator/health")).hasStatus(HttpStatus.OK);
        assertThat(mvc.get().uri("/v3/api-docs")).hasStatus(HttpStatus.OK);
        assertThat(mvc.get().uri("/mis-viajes")).hasStatus(HttpStatus.OK);
    }

    @Test
    void unknownApiRoutesNeedATokenBeforeAnything() {
        assertThat(mvc.get().uri("/api/v1/trips")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    private MvcTestResult register(String email, String password) {
        return mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, password)).exchange();
    }

    private MvcTestResult login(String email, String password) {
        return mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(body(email, password)).exchange();
    }

    private MvcTestResult me(String token) {
        return mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private static String body(String email, String password) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}";
    }

    private static String randomEmail() {
        return "u-" + UUID.randomUUID() + "@example.com";
    }

    private static DocumentContext json(MvcTestResult result) throws Exception {
        return JsonPath.parse(result.getResponse().getContentAsString());
    }

    private static void assertViolation(MvcTestResult result, String pointer, String code) throws Exception {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        DocumentContext body = json(result);
        assertThat(body.<String>read("$.type")).isEqualTo("urn:tripmap:problem:invalid-request");
        // Un mismo campo puede incumplir más de una regla (un email muy largo tampoco es válido).
        assertThat(body.<List<String>>read("$.errors[*].pointer")).isNotEmpty().containsOnly(pointer);
        assertThat(body.<List<String>>read("$.errors[*].code")).contains(code);
    }

    private static String token(JwtEncoder encoder, String issuer, UUID subject, Instant issuedAt, Instant expiresAt) {
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .subject(subject.toString())
                .issuedAt(issuedAt)
                .expiresAt(expiresAt)
                .id(UUID.randomUUID().toString())
                .claim("roles", List.of("USER"))
                .build();
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    private static JwtEncoder foreignEncoder() {
        JwtKeys other = JwtKeys.generate();
        RSAKey jwk = new RSAKey.Builder(other.publicKey()).privateKey(other.privateKey()).build();
        return new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(jwk)));
    }
}
