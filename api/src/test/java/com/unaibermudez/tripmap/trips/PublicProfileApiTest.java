package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.RegisterBody;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.trips.PublicFixtures.Account;
import com.unaibermudez.tripmap.trips.PublicFixtures.At;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Collectors;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.BeforeEach;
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
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** El perfil público y los destacados que elige cada persona. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class PublicProfileApiTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private TripRepository trips;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Autowired
    private PlatformTransactionManager transactionManager;

    private PublicFixtures fixtures;

    @BeforeEach
    void setUp() {
        fixtures = new PublicFixtures(mvc, jdbc, encoder, issuer, trips);
    }

    @Test
    void theFiguresComeOnlyFromPublicTripsIncludingItineraries() throws Exception {
        Account owner = fixtures.account();
        fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, null, At.of("IS", 1), At.of("FO", 3));
        fixtures.trip(owner, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, null,
                new At("IS", -20, 64, 1, 2, List.of()));
        fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PRIVATE, null, At.of("JP", 9));
        fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.LINK, null, At.of("NO", 9));

        MvcTestResult result = profile(owner.username().toUpperCase());
        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("max-age=60", "public");
        String raw = result.getResponse().getContentAsString();
        assertThat(raw).doesNotContain(owner.id().toString(), owner.email());
        DocumentContext body = JsonPath.parse(raw);
        assertThat(body.<String>read("$.username")).isEqualTo(owner.username());
        assertThat(body.<String>read("$.displayName")).isEqualTo("Ana Pública");
        assertThat(body.<Integer>read("$.stats.trips")).isEqualTo(2);
        assertThat(body.<Integer>read("$.stats.countries")).isEqualTo(2);
        assertThat(body.<Integer>read("$.stats.days")).isEqualTo(5);
        assertThat(body.<Integer>read("$.stats.stops")).isEqualTo(3);
        assertThat(body.<List<Object>>read("$.highlights")).isEmpty();
        assertThat(body.<Integer>read("$.trips.totalItems")).isEqualTo(2);
        assertThat(body.<List<Object>>read("$.trips.items")).hasSize(2);
        assertThat(JsonPath.<List<Object>>read(
                profile(owner.username() + "?size=1&page=1").getResponse().getContentAsString(), "$.trips.items"))
                .hasSize(1);
    }

    @Test
    void theSeededAuthorHasAProfile() throws Exception {
        MvcTestResult result = profile("TripMap");
        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<String>read(result.getResponse().getContentAsString(), "$.username"))
                .isEqualTo("tripmap");
    }

    @Test
    void everyReasonNotToShowAProfileGivesTheSame404() throws Exception {
        Account disabled = fixtures.account();
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", disabled.id());
        Account renamed = fixtures.account();
        fixtures.rename(renamed, RegisterBody.randomUsername(), "Ana");
        String registered = RegisterBody.randomUsername();
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(UUID.randomUUID() + "@example.com", "una contraseña larga", registered)))
                .hasStatus(HttpStatus.ACCEPTED);
        jdbc.update("UPDATE app_user SET email_verified_at = NULL WHERE username = ?", registered);

        List<String> names = List.of(RegisterBody.randomUsername(), disabled.username(), renamed.username(),
                registered, "admin", "no vale", "a".repeat(60));
        List<String> bodies = names.stream().map(name -> {
            MvcTestResult result = mvc.get().uri("/api/v1/public/users/{username}", name).exchange();
            assertThat(result).as(name).hasStatus(HttpStatus.NOT_FOUND);
            try {
                // La única diferencia admisible es la ruta que se ha pedido.
                return result.getResponse().getContentAsString().replaceAll("\"instance\":\"[^\"]*\"", "");
            } catch (java.io.UnsupportedEncodingException e) {
                throw new IllegalStateException(e);
            }
        }).distinct().toList();
        assertThat(bodies).hasSize(1);
    }

    @Test
    void highlightsAreSavedInOrderAndShownInTheProfile() throws Exception {
        Account owner = fixtures.account();
        UUID first = publicTrip(owner).getId();
        UUID second = publicTrip(owner).getId();

        assertThat(put(owner, second, first)).hasStatus(HttpStatus.OK);
        assertThat(mine(owner)).containsExactly(second.toString(), first.toString());
        assertThat(highlighted(owner)).containsExactly(second.toString(), first.toString());

        assertThat(put(owner, first)).hasStatus(HttpStatus.OK);
        assertThat(highlighted(owner)).containsExactly(first.toString());
        assertThat(put(owner)).hasStatus(HttpStatus.OK);
        assertThat(highlighted(owner)).isEmpty();

        MvcTestResult read = mvc.get().uri("/api/v1/me/highlights")
                .header(HttpHeaders.AUTHORIZATION, owner.bearer()).exchange();
        assertThat(read.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).doesNotContain("public");
    }

    @Test
    void aTripThatCannotBeHighlightedIsRejectedWithoutSayingWhy() throws Exception {
        Account owner = fixtures.account();
        Account other = fixtures.account();
        UUID mine = publicTrip(owner).getId();
        UUID foreign = publicTrip(other).getId();
        UUID hidden = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PRIVATE, null).getId();
        UUID linked = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.LINK, null).getId();
        assertThat(put(owner, mine)).hasStatus(HttpStatus.OK);

        List<String> bodies = new java.util.ArrayList<>();
        for (UUID rejected : List.of(foreign, hidden, linked, UUID.randomUUID())) {
            MvcTestResult result = put(owner, mine, rejected);
            assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
            bodies.add(result.getResponse().getContentAsString());
        }
        assertThat(bodies.stream().distinct()).hasSize(1);
        assertThat(JsonPath.<List<String>>read(bodies.get(0), "$.errors[*].pointer")).containsExactly("/tripIds/1");
        assertThat(JsonPath.<List<String>>read(bodies.get(0), "$.errors[*].code")).containsExactly("not-eligible");

        assertThat(put(owner, mine, mine)).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(put(owner, mine, publicTrip(owner).getId(), publicTrip(owner).getId()))
                .hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(putRaw(owner, "{}")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(putRaw(owner, "{\"tripIds\":[null]}")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(mine(owner)).containsExactly(mine.toString());
    }

    @Test
    void aHighlightThatStopsBeingPublicOrIsDeletedDisappearsQuietly() throws Exception {
        Account owner = fixtures.account();
        Trip hidden = publicTrip(owner);
        Trip deleted = publicTrip(owner);
        assertThat(put(owner, hidden.getId(), deleted.getId())).hasStatus(HttpStatus.OK);

        jdbc.update("UPDATE trip SET visibility = 'PRIVATE' WHERE id = ?", hidden.getId());
        assertThat(highlighted(owner)).containsExactly(deleted.getId().toString());
        assertThat(mvc.delete().uri("/api/v1/trips/" + deleted.getId())
                .header(HttpHeaders.AUTHORIZATION, owner.bearer())).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(highlighted(owner)).isEmpty();
        assertThat(mine(owner)).isEmpty();
    }

    @Test
    void simultaneousSavesLeaveOneOfTheTwoLists() throws Exception {
        Account owner = fixtures.account();
        UUID a = publicTrip(owner).getId();
        UUID b = publicTrip(owner).getId();
        UUID c = publicTrip(owner).getId();

        for (int i = 0; i < 10; i++) {
            CompletableFuture<MvcTestResult> one = CompletableFuture.supplyAsync(() -> put(owner, a, b));
            CompletableFuture<MvcTestResult> two = CompletableFuture.supplyAsync(() -> put(owner, c, a));
            assertThat(one.join()).hasStatus(HttpStatus.OK);
            assertThat(two.join()).hasStatus(HttpStatus.OK);
            assertThat(mine(owner)).isIn(List.of(a.toString(), b.toString()), List.of(c.toString(), a.toString()));
        }
    }

    /** El borrado bloquea la cuenta y luego sus viajes; guardar destacados tiene que seguir ese orden. */
    @Test
    void savingHighlightsWhileTheAccountIsDeletedDoesNotDeadlock() {
        Account owner = fixtures.account();
        UUID trip = publicTrip(owner).getId();

        CompletableFuture<MvcTestResult> save = new TransactionTemplate(transactionManager).execute(status -> {
            jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", owner.id());
            CompletableFuture<MvcTestResult> saving = CompletableFuture.supplyAsync(() -> put(owner, trip));
            Awaitility.await().pollInSameThread().until(() -> jdbc.queryForObject("""
                    SELECT EXISTS (SELECT 1 FROM pg_locks
                    WHERE NOT granted AND pg_backend_pid() = ANY (pg_blocking_pids(pid)))""", Boolean.class));
            jdbc.update("DELETE FROM app_user WHERE id = ?", owner.id());
            return saving;
        });

        assertThat(save.join()).hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void highlightsAreInTheExportAndGoWithTheAccount() throws Exception {
        Account owner = fixtures.account();
        UUID trip = publicTrip(owner).getId();
        assertThat(put(owner, trip)).hasStatus(HttpStatus.OK);

        MvcTestResult export = mvc.get().uri("/api/v1/me/export")
                .header(HttpHeaders.AUTHORIZATION, owner.bearer()).exchange();
        assertThat(export).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<List<String>>read(export.getResponse().getContentAsString(), "$.highlights"))
                .containsExactly(trip.toString());

        assertThat(mvc.delete().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, owner.bearer())
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + owner.email() + "\"}"))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM profile_highlight WHERE user_id = ?", Integer.class,
                owner.id())).isZero();
    }

    private Trip publicTrip(Account owner) {
        return fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, null, At.of("ES", 1));
    }

    private MvcTestResult profile(String path) {
        return mvc.get().uri("/api/v1/public/users/" + path).exchange();
    }

    private List<String> highlighted(Account owner) throws Exception {
        return JsonPath.read(profile(owner.username()).getResponse().getContentAsString(), "$.highlights[*].id");
    }

    private List<String> mine(Account owner) throws Exception {
        return JsonPath.read(mvc.get().uri("/api/v1/me/highlights").header(HttpHeaders.AUTHORIZATION, owner.bearer())
                .exchange().getResponse().getContentAsString(), "$.tripIds");
    }

    private MvcTestResult put(Account owner, UUID... ids) {
        return putRaw(owner, "{\"tripIds\":["
                + Arrays.stream(ids).map(id -> "\"" + id + "\"").collect(Collectors.joining(",")) + "]}");
    }

    private MvcTestResult putRaw(Account owner, String body) {
        return mvc.put().uri("/api/v1/me/highlights").header(HttpHeaders.AUTHORIZATION, owner.bearer())
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }
}
