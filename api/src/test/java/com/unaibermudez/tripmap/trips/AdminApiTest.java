package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Administración mínima: desactivar cuentas y retirar viajes. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AdminApiTest {

    private static final String PASSWORD = "una-contraseña-larga-1";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private PasswordEncoder passwords;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private record Account(UUID id, String email, String token) {
    }

    private Account account(String role) {
        UUID id = UUID.randomUUID();
        String email = "u-" + id + "@example.com";
        jdbc.update("INSERT INTO app_user (id, email, role, password_hash) VALUES (?, ?, ?, ?)", id, email, role,
                passwords.encode(PASSWORD));
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        String token = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
        return new Account(id, email, token);
    }

    private record Trip(String id, String slug) {
    }

    private Trip trip(Account owner, String visibility) throws Exception {
        MvcTestResult created = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"visibility\":\"" + visibility + "\"}").exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        String body = created.getResponse().getContentAsString();
        return new Trip(JsonPath.read(body, "$.id"), JsonPath.read(body, "$.slug"));
    }

    private MvcTestResult post(Account who, String uri) {
        return mvc.post().uri(uri).header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token()).exchange();
    }

    private MvcTestResult login(Account who) {
        return mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + who.email() + "\",\"password\":\"" + PASSWORD + "\"}").exchange();
    }

    private String visibility(String tripId) {
        return jdbc.queryForObject("SELECT visibility FROM trip WHERE id = ?::uuid", String.class, tripId);
    }

    private int publicStatus(Trip trip) {
        return mvc.get().uri("/api/v1/public/trips/{slug}", trip.slug()).exchange().getResponse().getStatus();
    }

    @Test
    void onlyAnAdminReachesTheAdminEndpoints() {
        Account admin = account("ADMIN");
        Account user = account("USER");
        UUID target = UUID.randomUUID();

        for (String uri : List.of("/api/v1/admin/users", "/api/v1/admin/trips")) {
            assertThat(mvc.get().uri(uri).exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
            assertThat(mvc.get().uri(uri).header(HttpHeaders.AUTHORIZATION, "Bearer " + user.token()).exchange())
                    .hasStatus(HttpStatus.FORBIDDEN);
            assertThat(mvc.get().uri(uri).header(HttpHeaders.AUTHORIZATION, "Bearer " + admin.token()).exchange())
                    .hasStatus(HttpStatus.OK);
        }
        assertThat(post(user, "/api/v1/admin/users/" + target + "/disable")).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(post(user, "/api/v1/admin/trips/" + target + "/unpublish")).hasStatus(HttpStatus.FORBIDDEN);
    }

    @Test
    void disablingAnAccountBlocksLoginAndMakesItsTripsPrivateButLeavesOthersAlone() throws Exception {
        Account admin = account("ADMIN");
        Account abuser = account("USER");
        Account bystander = account("USER");
        Trip published = trip(abuser, "PUBLIC");
        Trip shared = trip(abuser, "LINK");
        Trip private_ = trip(abuser, "PRIVATE");
        Trip othersPublic = trip(bystander, "PUBLIC");
        jdbc.update("UPDATE trip SET featured = true WHERE id = ?::uuid", published.id());
        long versionBefore = jdbc.queryForObject("SELECT version FROM trip WHERE id = ?::uuid", Long.class, published.id());
        assertThat(login(abuser)).hasStatus(HttpStatus.OK);
        assertThat(publicStatus(published)).isEqualTo(200);

        assertThat(post(admin, "/api/v1/admin/users/" + abuser.id() + "/disable")).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(login(abuser)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(visibility(published.id())).isEqualTo("PRIVATE");
        assertThat(visibility(shared.id())).isEqualTo("PRIVATE");
        assertThat(visibility(private_.id())).isEqualTo("PRIVATE");
        assertThat(jdbc.queryForObject("SELECT featured FROM trip WHERE id = ?::uuid", Boolean.class, published.id()))
                .isFalse();
        assertThat(jdbc.queryForObject("SELECT version FROM trip WHERE id = ?::uuid", Long.class, published.id()))
                .isGreaterThan(versionBefore);
        assertThat(publicStatus(published)).isEqualTo(404);
        assertThat(visibility(othersPublic.id())).isEqualTo("PUBLIC");
        assertThat(publicStatus(othersPublic)).isEqualTo(200);
        // Repetir no falla.
        assertThat(post(admin, "/api/v1/admin/users/" + abuser.id() + "/disable")).hasStatus(HttpStatus.NO_CONTENT);
    }

    /**
     * La desactivación espera por el primer viaje que va a cambiar y el guardado, que ya tiene el segundo, se pone
     * detrás: al soltarlo, sin un orden común cada uno pide lo que tiene el otro.
     */
    @Test
    void disablingAnAccountWhileItSavesItsHighlightsDoesNotDeadlock() throws Exception {
        Account admin = account("ADMIN");
        Account owner = account("USER");
        trip(owner, "PUBLIC");
        trip(owner, "PUBLIC");
        // El orden en que los recorre el UPDATE de la desactivación.
        List<String> ids = jdbc.queryForList("SELECT id::text FROM trip WHERE owner_id = ? ORDER BY ctid", String.class,
                owner.id());

        List<CompletableFuture<MvcTestResult>> results = new TransactionTemplate(transactionManager).execute(status -> {
            jdbc.queryForList("SELECT id FROM trip WHERE id = ?::uuid FOR UPDATE", ids.get(0));
            CompletableFuture<MvcTestResult> disabling = CompletableFuture.supplyAsync(
                    () -> post(admin, "/api/v1/admin/users/" + owner.id() + "/disable"));
            LockWaits.untilDoneOrWaiting(jdbc, disabling, 1);
            CompletableFuture<MvcTestResult> saving = CompletableFuture.supplyAsync(() -> mvc.put()
                    .uri("/api/v1/me/highlights").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"tripIds\":[\"" + ids.get(1) + "\",\"" + ids.get(0) + "\"]}").exchange());
            LockWaits.untilDoneOrWaiting(jdbc, saving, 2);
            return List.of(disabling, saving);
        });

        assertThat(results.get(0).join()).hasStatus(HttpStatus.NO_CONTENT);
        // Cuando le toca, ya no son públicos.
        assertThat(results.get(1).join()).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(ids).allSatisfy(id -> assertThat(visibility(id)).isEqualTo("PRIVATE"));
    }

    @Test
    void enablingLetsThePersonInAgainWithTheirTripsStillPrivate() throws Exception {
        Account admin = account("ADMIN");
        Account user = account("USER");
        Trip published = trip(user, "PUBLIC");
        post(admin, "/api/v1/admin/users/" + user.id() + "/disable");

        assertThat(post(admin, "/api/v1/admin/users/" + user.id() + "/enable")).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(login(user)).hasStatus(HttpStatus.OK);
        assertThat(visibility(published.id())).isEqualTo("PRIVATE");
    }

    @Test
    void anAdminCannotDisableTheirOwnAccountAndAnUnknownAccountIsNotFound() {
        Account admin = account("ADMIN");

        assertThat(post(admin, "/api/v1/admin/users/" + admin.id() + "/disable")).hasStatus(HttpStatus.CONFLICT);
        assertThat(post(admin, "/api/v1/admin/users/" + UUID.randomUUID() + "/disable"))
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(login(admin)).hasStatus(HttpStatus.OK);
    }

    @Test
    void theUserListShowsWhoIsDisabled() throws Exception {
        Account admin = account("ADMIN");
        Account user = account("USER");
        post(admin, "/api/v1/admin/users/" + user.id() + "/disable");

        String body = mvc.get().uri("/api/v1/admin/users?size=100").header(HttpHeaders.AUTHORIZATION, "Bearer " + admin.token())
                .exchange().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);

        assertThat(JsonPath.<List<Boolean>>read(body, "$.items[?(@.id=='" + user.id() + "')].disabled"))
                .containsExactly(true);
        assertThat(body).doesNotContain("password");
    }

    @Test
    void unpublishingATripMakesItPrivateAndOutOfTheCatalogAndOnlyListsNonPrivateOnes() throws Exception {
        Account admin = account("ADMIN");
        Account owner = account("USER");
        Trip published = trip(owner, "PUBLIC");
        Trip private_ = trip(owner, "PRIVATE");
        jdbc.update("UPDATE trip SET featured = true WHERE id = ?::uuid", published.id());

        String before = mvc.get().uri("/api/v1/admin/trips?size=100").header(HttpHeaders.AUTHORIZATION, "Bearer " + admin.token())
                .exchange().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        assertThat(JsonPath.<List<String>>read(before, "$.items[*].id")).contains(published.id()).doesNotContain(private_.id());

        assertThat(post(admin, "/api/v1/admin/trips/" + published.id() + "/unpublish")).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(visibility(published.id())).isEqualTo("PRIVATE");
        assertThat(jdbc.queryForObject("SELECT featured FROM trip WHERE id = ?::uuid", Boolean.class, published.id()))
                .isFalse();
        assertThat(publicStatus(published)).isEqualTo(404);
        assertThat(post(admin, "/api/v1/admin/trips/" + published.id() + "/unpublish")).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(post(admin, "/api/v1/admin/trips/" + UUID.randomUUID() + "/unpublish"))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    // --- Retirado: no se publica hasta que un administrador lo permite ---

    @Test
    void aWithdrawnTripCannotBePublishedByAnyoneUntilAnAdminAllowsIt() throws Exception {
        Account admin = account("ADMIN");
        Account owner = account("USER");
        Trip trip = trip(owner, "PUBLIC");
        withdraw(admin, trip);

        for (Account who : List.of(owner, admin)) {
            for (String visibility : List.of("LINK", "PUBLIC")) {
                MvcTestResult result = publish(who, trip, visibility);
                assertThat(result).hasStatus(HttpStatus.FORBIDDEN);
                assertThat(result).bodyJson().extractingPath("$.type")
                        .isEqualTo("urn:tripmap:problem:trip-withdrawn");
                assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo(
                        "Un administrador ha retirado este viaje y no se puede publicar. Puedes seguir editándolo.");
            }
        }
        assertThat(visibility(trip.id())).isEqualTo("PRIVATE");

        // Lo demás sigue siendo suyo, y guardarlo no quita la marca.
        assertThat(patch(owner, trip, "{\"title\":\"Otro\",\"visibility\":\"PRIVATE\"}")).hasStatus(HttpStatus.OK);
        assertThat(get(owner, "/api/v1/trips/" + trip.id())).bodyJson().extractingPath("$.withdrawnAt").isNotNull();
        assertThat(publish(owner, trip, "PUBLIC")).hasStatus(HttpStatus.FORBIDDEN);

        assertThat(post(admin, "/api/v1/admin/trips/" + trip.id() + "/allow-publishing"))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(visibility(trip.id())).isEqualTo("PRIVATE");
        assertThat(get(owner, "/api/v1/trips/" + trip.id())).bodyJson().extractingPath("$.withdrawnAt").isNull();
        assertThat(publish(owner, trip, "PUBLIC")).hasStatus(HttpStatus.OK);
        assertThat(publicStatus(trip)).isEqualTo(200);
    }

    @Test
    void withdrawingAndAllowingCanBeRepeatedAndOnlyExistingTripsHaveThem() throws Exception {
        Account admin = account("ADMIN");
        Trip trip = trip(account("USER"), "PRIVATE");
        withdraw(admin, trip);
        Map<String, Object> first = mark(trip);
        withdraw(admin, trip);
        // Ni cambia la fecha ni sube la versión.
        assertThat(mark(trip)).isEqualTo(first);

        for (int i = 0; i < 2; i++) {
            assertThat(post(admin, "/api/v1/admin/trips/" + trip.id() + "/allow-publishing"))
                    .hasStatus(HttpStatus.NO_CONTENT);
            assertThat(mark(trip)).containsEntry("withdrawn_at", null).containsEntry("version", first.get("version"));
        }
        assertThat(post(admin, "/api/v1/admin/trips/" + UUID.randomUUID() + "/allow-publishing"))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void withdrawnTripsHaveTheirOwnListAndNoPublicAnswerMentionsIt() throws Exception {
        Account admin = account("ADMIN");
        Account owner = account("USER");
        Trip withdrawn = trip(owner, "PUBLIC");
        Trip published = trip(owner, "PUBLIC");
        withdraw(admin, withdrawn);

        String list = get(admin, "/api/v1/admin/trips?size=100&withdrawn=true").getResponse().getContentAsString();
        assertThat(JsonPath.<List<String>>read(list, "$.items[*].id")).contains(withdrawn.id())
                .doesNotContain(published.id());
        assertThat(JsonPath.<List<String>>read(list, "$.items[*].withdrawnAt")).doesNotContainNull();
        assertThat(JsonPath.<List<String>>read(get(admin, "/api/v1/admin/trips?size=100").getResponse()
                .getContentAsString(), "$.items[*].id")).contains(published.id()).doesNotContain(withdrawn.id());

        assertThat(get(account("USER"), "/api/v1/trips/" + withdrawn.id())).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/api/v1/public/trips/{slug}", published.slug()).exchange().getResponse()
                .getContentAsString()).doesNotContain("withdrawn");
    }

    @Test
    void disablingAndEnablingTheAccountKeepsTheMark() throws Exception {
        Account admin = account("ADMIN");
        Account owner = account("USER");
        Trip trip = trip(owner, "PUBLIC");
        withdraw(admin, trip);
        post(admin, "/api/v1/admin/users/" + owner.id() + "/disable");
        post(admin, "/api/v1/admin/users/" + owner.id() + "/enable");

        assertThat(publish(owner, trip, "PUBLIC")).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(visibility(trip.id())).isEqualTo("PRIVATE");
    }

    /** Los dos esperan a la fila del viaje; gane quien gane, acaba retirado y privado. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void withdrawingWhileTheOwnerPublishesNeverEndsInAVisibleTrip(boolean adminFirst) throws Exception {
        Account admin = account("ADMIN");
        Account owner = account("USER");
        Trip trip = trip(owner, "PRIVATE");
        Supplier<MvcTestResult> withdrawing = () -> post(admin, "/api/v1/admin/trips/" + trip.id() + "/unpublish");
        Supplier<MvcTestResult> publishing = () -> patch(owner, trip, "\"0\"", "{\"visibility\":\"PUBLIC\"}");

        List<CompletableFuture<MvcTestResult>> both = new TransactionTemplate(transactionManager).execute(status -> {
            jdbc.queryForList("SELECT id FROM trip WHERE id = ?::uuid FOR UPDATE", trip.id());
            CompletableFuture<MvcTestResult> first =
                    CompletableFuture.supplyAsync(adminFirst ? withdrawing : publishing);
            LockWaits.untilDoneOrWaiting(jdbc, first, 1);
            CompletableFuture<MvcTestResult> second =
                    CompletableFuture.supplyAsync(adminFirst ? publishing : withdrawing);
            LockWaits.untilDoneOrWaiting(jdbc, second, 2);
            assertThat(List.of(first, second)).noneMatch(CompletableFuture::isDone);
            return List.of(first, second);
        });

        assertThat(both.get(adminFirst ? 0 : 1).join()).hasStatus(HttpStatus.NO_CONTENT);
        MvcTestResult published = both.get(adminFirst ? 1 : 0).join();
        assertThat(published).hasStatus(adminFirst ? HttpStatus.FORBIDDEN : HttpStatus.OK);
        if (adminFirst) {
            assertThat(published).bodyJson().extractingPath("$.type").isEqualTo("urn:tripmap:problem:trip-withdrawn");
        }
        assertThat(visibility(trip.id())).isEqualTo("PRIVATE");
        assertThat(mark(trip).get("withdrawn_at")).isNotNull();
        assertThat(publicStatus(trip)).isEqualTo(404);
    }

    private void withdraw(Account admin, Trip trip) {
        assertThat(post(admin, "/api/v1/admin/trips/" + trip.id() + "/unpublish")).hasStatus(HttpStatus.NO_CONTENT);
    }

    private Map<String, Object> mark(Trip trip) {
        return jdbc.queryForMap("SELECT withdrawn_at, version FROM trip WHERE id = ?::uuid", trip.id());
    }

    private MvcTestResult get(Account who, String uri) {
        return mvc.get().uri(uri).header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token()).exchange();
    }

    private MvcTestResult publish(Account who, Trip trip, String visibility) {
        return patch(who, trip, "{\"visibility\":\"" + visibility + "\"}");
    }

    /** Con la versión que tenga ahora. */
    private MvcTestResult patch(Account who, Trip trip, String body) {
        return patch(who, trip, "\"" + mark(trip).get("version") + "\"", body);
    }

    private MvcTestResult patch(Account who, Trip trip, String etag, String body) {
        return mvc.patch().uri("/api/v1/trips/" + trip.id()).header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token())
                .header(HttpHeaders.IF_MATCH, etag).contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }
}
