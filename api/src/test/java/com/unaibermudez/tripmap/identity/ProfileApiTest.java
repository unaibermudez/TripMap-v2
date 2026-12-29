package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.RegisterBody;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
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
import tools.jackson.databind.json.JsonMapper;

/** El username y el nombre visible: alta, cambio, nombres antiguos, carreras y exportación. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class ProfileApiTest {

    private static final String PASSWORD = "una contraseña larga";
    private static final String TAKEN = "urn:tripmap:problem:username-taken";
    private static final String RESERVED = "urn:tripmap:problem:username-reserved";
    private static final String LIMIT = "urn:tripmap:problem:username-limit";
    private static final int ROUNDS = 20;

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private JwtProperties properties;

    @Autowired
    private JsonMapper json;

    @Test
    void anAccountWithoutThemReadsNullAndChoosesThemLater() throws Exception {
        UUID user = user();
        MvcTestResult before = me(user);
        assertThat(before).hasStatus(HttpStatus.OK);
        Map<String, Object> body = JsonPath.read(before.getResponse().getContentAsString(), "$");
        assertThat(body).containsEntry("username", null).containsEntry("displayName", null);

        String username = name();
        MvcTestResult saved = save(user, "  " + username.toUpperCase() + " ", "  Ana Núñez 🏔️ ");

        assertThat(saved).hasStatus(HttpStatus.OK);
        for (MvcTestResult result : List.of(saved, me(user))) {
            assertThat(result).bodyJson().extractingPath("$.username").isEqualTo(username);
            assertThat(result).bodyJson().extractingPath("$.displayName").isEqualTo("Ana Núñez 🏔️");
            assertThat(result).bodyJson().extractingPath("$.id").isEqualTo(user.toString());
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "ab", "abcdefghijklmnopqrstu", "-ana", "ana-", "ana--b", "ana_b", "ana b", "añá",
            "ana.b", "ana\n b", "аna"})
    void malformedUsernamesAreA400WithTheirPointer(String username) throws Exception {
        assertViolation(save(user(), username, "Ana"), "/username", "pattern");
        assertViolation(register(email(), username, "Ana"), "/username", "pattern");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   ", "\u00a0", "\u200d", "Ana\u0000", "Ana\nB", "Ana\u202eB", "Ana\u2066B", "Ana\u200fB",
            "Ana\u200bB", "Ana\u2028B", "Ana\ud800",
            "\u3164", "\u2800", "\u115f\uffa0", "\u00a0\u3164\u00a0"})
    void displayNamesNeedSomethingVisibleAndNoControlOrBidiCharacters(String displayName) throws Exception {
        assertViolation(save(user(), name(), displayName), "/displayName", "visible-text");
        assertViolation(register(email(), name(), displayName), "/displayName", "visible-text");
    }

    @Test
    void nonBreakingSpacesAroundTheDisplayNameAreTrimmed() throws Exception {
        MvcTestResult saved = save(user(), name(), "\u00a0\u202f Ana\u00a0Núñez \u2007\u00a0");

        assertThat(saved).hasStatus(HttpStatus.OK);
        assertThat(saved).bodyJson().extractingPath("$.displayName").isEqualTo("Ana\u00a0Núñez");
    }

    @Test
    void bothAreRequiredAndTheDisplayNameHasAMaximum() throws Exception {
        assertViolation(save(user(), null, "Ana"), "/username", "not-null");
        assertViolation(save(user(), name(), null), "/displayName", "not-null");
        assertViolation(register(email(), null, "Ana"), "/username", "not-null");
        assertViolation(register(email(), name(), null), "/displayName", "not-null");
        assertViolation(save(user(), name(), "a".repeat(51)), "/displayName", "size");
        assertThat(save(user(), name(), "a".repeat(50))).hasStatus(HttpStatus.OK);
    }

    @ParameterizedTest
    @ValueSource(strings = {"tripmap", "TripMap", "admin", "mis-viajes", "recuperar-contrasena", "api"})
    void reservedNamesAreRejected(String username) throws Exception {
        assertUnavailable(save(user(), username, "Ana"), RESERVED, "reserved");
        assertUnavailable(register(email(), username, "Ana"), RESERVED, "reserved");
    }

    @Test
    void aUsernameIsUniqueWithoutDistinguishingCase() throws Exception {
        String username = name();
        assertThat(save(user(), username, "Ana")).hasStatus(HttpStatus.OK);

        assertUnavailable(save(user(), username.toUpperCase(), "Otra"), TAKEN, "taken");
        assertUnavailable(register(email(), username.toUpperCase(), "Otra"), TAKEN, "taken");
    }

    @Test
    void theDatabaseItselfRejectsDuplicatesUppercaseAndNamesOfOthers() {
        UUID ana = user();
        UUID other = user();
        String username = name();
        assertThat(save(ana, username, "Ana")).hasStatus(HttpStatus.OK);

        assertThatThrownBy(() -> jdbc.update("INSERT INTO username_claim (username, user_id, used) VALUES (?, ?, true)",
                username, other)).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO username_claim (username, user_id, used) VALUES (?, ?, true)",
                username.toUpperCase(), other)).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbc.update("UPDATE app_user SET username = ? WHERE id = ?", username, other))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void theFormerUsernameStaysReservedForItsOwner() throws Exception {
        UUID ana = user();
        String first = name();
        String second = name();
        save(ana, first, "Ana");
        assertThat(save(ana, second, "Ana")).hasStatus(HttpStatus.OK);

        assertUnavailable(save(user(), first, "Otra"), TAKEN, "taken");
        assertUnavailable(register(email(), first, "Otra"), TAKEN, "taken");
        assertThat(save(ana, first, "Ana")).hasStatus(HttpStatus.OK);
        assertUnavailable(save(user(), second, "Otra"), TAKEN, "taken");
    }

    @Test
    void anAccountKeepsAtMostTenFormerUsernamesAndCanStillGoBack() throws Exception {
        UUID ana = user();
        List<String> names = new ArrayList<>();
        for (int i = 0; i < Usernames.MAX_FORMER + 1; i++) {
            names.add(name());
            assertThat(save(ana, names.getLast(), "Ana")).hasStatus(HttpStatus.OK);
        }

        String extra = name();
        assertUnavailable(save(ana, extra, "Cambiado"), LIMIT, "limit");
        assertThat(me(ana)).bodyJson().extractingPath("$.username").isEqualTo(names.getLast());
        assertThat(me(ana)).bodyJson().extractingPath("$.displayName").isEqualTo("Ana");
        // El que no pudo quedarse sigue libre, y volver a uno suyo o cambiar solo el nombre no gasta cupo.
        assertThat(save(user(), extra, "Otra")).hasStatus(HttpStatus.OK);
        assertThat(save(ana, names.getFirst(), "Ana")).hasStatus(HttpStatus.OK);
        assertThat(save(ana, names.getFirst(), "Ana María")).hasStatus(HttpStatus.OK);
    }

    /** Lo que se ve desde fuera tiene que ser idéntico, también al volver a pedir el mismo username. */
    @Test
    void theUsernameDoesNotRevealWhetherTheEmailHadAnAccount() throws Exception {
        String known = email();
        String knownUsername = name();
        assertThat(register(known, knownUsername, "Ana")).hasStatus(HttpStatus.ACCEPTED);
        String unknown = email();

        assertUnavailable(register(known, knownUsername, "Otra"), TAKEN, "taken");
        assertUnavailable(register(unknown, knownUsername, "Otra"), TAKEN, "taken");

        for (String email : List.of(known, unknown)) {
            String username = name();
            MvcTestResult accepted = register(email, username, "Otra");
            assertThat(accepted).hasStatus(HttpStatus.ACCEPTED);
            assertThat(accepted.getResponse().getContentAsString()).isEmpty();
            assertUnavailable(register(email(), username, "Otra"), TAKEN, "taken");
            assertUnavailable(register(email, username, "Otra"), TAKEN, "taken");
            assertUnavailable(save(user(), username, "Otra"), TAKEN, "taken");
        }

        UUID owner = jdbc.queryForObject("SELECT id FROM app_user WHERE email = ?", UUID.class, known);
        assertThat(me(owner)).bodyJson().extractingPath("$.username").isEqualTo(knownUsername);
        assertThat(me(owner)).bodyJson().extractingPath("$.displayName").isEqualTo("Ana");
        // Lo apartado no lo ha usado nunca, pero es suyo si lo quiere.
        assertThat(formerInExport(owner)).isEmpty();
        String held = jdbc.queryForObject("SELECT username FROM username_claim WHERE user_id = ? AND NOT used",
                String.class, owner);
        assertThat(save(owner, held, "Ana")).hasStatus(HttpStatus.OK);
    }

    @Test
    void aRejectedUsernameCreatesNoAccount() throws Exception {
        String username = name();
        save(user(), username, "Ana");
        String email = email();

        assertUnavailable(register(email, username, "Otra"), TAKEN, "taken");

        assertThat(count("SELECT count(*) FROM app_user WHERE email = ?", email)).isZero();
    }

    @Test
    void errorsNeverCarryTheEmail() throws Exception {
        UUID ana = user();
        String username = name();
        save(ana, username, "Ana");

        String email = email();
        assertThat(register(email, username, "Otra").getResponse().getContentAsString()).doesNotContain("@");
        assertThat(save(user(), username, "Otra").getResponse().getContentAsString()).doesNotContain("@");
    }

    @Test
    void theExportHasTheNamesAndDeletingTheAccountFreesThem() throws Exception {
        UUID ana = user();
        String first = name();
        String second = name();
        save(ana, first, "Ana");
        save(ana, second, "Ana");

        MvcTestResult export = export(ana);
        assertThat(export).bodyJson().extractingPath("$.account.username").isEqualTo(second);
        assertThat(export).bodyJson().extractingPath("$.account.displayName").isEqualTo("Ana");
        assertThat(formerInExport(ana)).containsExactly(first);

        assertThat(mvc.delete().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, bearer(ana))
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + ana + "@example.com\"}"))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(save(user(), first, "Otra")).hasStatus(HttpStatus.OK);
        assertThat(save(user(), second, "Otra")).hasStatus(HttpStatus.OK);
        assertThat(save(ana, name(), "Ana")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void twoAccountsAskingForTheSameUsernameHaveOneWinner() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            UUID one = user();
            UUID two = user();
            String username = name();
            assertThat(race(() -> save(one, username, "Una"), () -> save(two, username, "Otra")))
                    .containsExactlyInAnyOrder(200, 409);
            assertThat(count("SELECT count(*) FROM app_user WHERE username = ?", username)).isEqualTo(1);
        }
    }

    @Test
    void anAccountLeavingAUsernameNeverLosesItToAnother() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            UUID owner = user();
            UUID other = user();
            String username = name();
            save(owner, username, "Una");
            assertThat(race(() -> save(owner, name(), "Una"), () -> save(other, username, "Otra")))
                    .containsExactly(200, 409);
        }
    }

    @Test
    void twoRegistrationsWithTheSameUsernameHaveOneWinner() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            String username = name();
            assertThat(race(() -> register(email(), username, "Una"), () -> register(email(), username, "Otra")))
                    .containsExactlyInAnyOrder(202, 409);
        }
    }

    @Test
    void twoRegistrationsWithTheSameEmailLookTheSameAndCreateOneAccount() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            String email = email();
            String one = name();
            String two = name();
            assertThat(race(() -> register(email, one, "Una"), () -> register(email, two, "Otra")))
                    .containsExactly(202, 202);
            assertThat(count("SELECT count(*) FROM app_user WHERE email = ?", email)).isEqualTo(1);
            assertThat(count("SELECT count(*) FROM username_claim WHERE username IN (?, ?)", one, two)).isEqualTo(2);
        }
    }

    /** Lanza las dos a la vez y devuelve sus códigos, en el mismo orden. */
    private static List<Integer> race(Callable<MvcTestResult> one, Callable<MvcTestResult> two) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            CountDownLatch start = new CountDownLatch(1);
            List<Future<Integer>> results = List.of(one, two).stream().map(request -> pool.submit(() -> {
                start.await();
                return request.call().getResponse().getStatus();
            })).toList();
            start.countDown();
            return List.of(results.get(0).get(), results.get(1).get());
        }
    }

    private static void assertViolation(MvcTestResult result, String pointer, String code) throws Exception {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        String body = result.getResponse().getContentAsString();
        assertThat(JsonPath.<String>read(body, "$.type")).isEqualTo("urn:tripmap:problem:invalid-request");
        assertThat(JsonPath.<List<String>>read(body, "$.errors[*].pointer")).containsExactly(pointer);
        assertThat(JsonPath.<List<String>>read(body, "$.errors[*].code")).containsExactly(code);
    }

    private static void assertUnavailable(MvcTestResult result, String type, String code) throws Exception {
        assertThat(result).hasStatus(HttpStatus.CONFLICT);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        String body = result.getResponse().getContentAsString();
        assertThat(JsonPath.<String>read(body, "$.type")).isEqualTo(type);
        assertThat(JsonPath.<List<String>>read(body, "$.errors[*].pointer")).containsExactly("/username");
        assertThat(JsonPath.<List<String>>read(body, "$.errors[*].code")).containsExactly(code);
    }

    private MvcTestResult save(UUID user, String username, String displayName) {
        return mvc.put().uri("/api/v1/me/profile").header(HttpHeaders.AUTHORIZATION, bearer(user))
                .contentType(MediaType.APPLICATION_JSON).content(body(null, username, displayName)).exchange();
    }

    private MvcTestResult register(String email, String username, String displayName) {
        return mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(body(email, username, displayName)).exchange();
    }

    private String body(String email, String username, String displayName) {
        Map<String, Object> body = new java.util.HashMap<>();
        body.put("username", username);
        body.put("displayName", displayName);
        if (email != null) {
            body.put("email", email);
            body.put("password", PASSWORD);
        }
        // En ASCII: un sustituto suelto no se puede codificar en UTF-8 y llegaría como un «?».
        StringBuilder ascii = new StringBuilder();
        json.writeValueAsString(body).chars().forEach(c -> ascii.append(
                c < 128 ? String.valueOf((char) c) : String.format("\\u%04x", c)));
        return ascii.toString();
    }

    private MvcTestResult me(UUID user) {
        return mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, bearer(user)).exchange();
    }

    private MvcTestResult export(UUID user) {
        return mvc.get().uri("/api/v1/me/export").header(HttpHeaders.AUTHORIZATION, bearer(user)).exchange();
    }

    private List<String> formerInExport(UUID user) throws Exception {
        return JsonPath.read(export(user).getResponse().getContentAsString(), "$.account.formerUsernames");
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, id + "@example.com");
        return id;
    }

    private String bearer(UUID user) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(properties.issuer()).subject(user.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), claims)).getTokenValue();
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    private static String email() {
        return "p-" + UUID.randomUUID() + "@example.com";
    }

    private static String name() {
        return RegisterBody.randomUsername();
    }
}
