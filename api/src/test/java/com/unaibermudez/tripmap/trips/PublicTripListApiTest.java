package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.trips.PublicFixtures.Account;
import com.unaibermudez.tripmap.trips.PublicFixtures.At;
import jakarta.persistence.EntityManagerFactory;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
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

/** La lista de todos los viajes públicos y el autor en la vista pública de un viaje. */
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class PublicTripListApiTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private TripRepository trips;

    @Autowired
    private EntityManagerFactory entityManagers;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private PublicFixtures fixtures;

    @BeforeEach
    void setUp() {
        fixtures = new PublicFixtures(mvc, jdbc, encoder, issuer, trips);
    }

    @Test
    void pagesWalkEveryPublicTripOnceInAStableOrder() throws Exception {
        Account owner = fixtures.account();
        // Mismo título y sin fecha: el desempate es el id.
        for (int i = 0; i < 5; i++) {
            Trip trip = fixtures.trip(owner, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, null);
            jdbc.update("UPDATE trip SET title = 'Gemelo' WHERE id = ?", trip.getId());
        }
        Trip hidden = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PRIVATE, null);
        Trip linked = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.LINK, null);

        List<String> ids = new ArrayList<>();
        int total = read("/api/v1/public/trips?size=1").<Integer>read("$.totalItems");
        for (int page = 0; page * 7 < total; page++) {
            ids.addAll(read("/api/v1/public/trips?size=7&page=" + page).read("$.items[*].id"));
        }
        int expected = jdbc.queryForObject("""
                SELECT count(*) FROM trip t JOIN app_user u ON u.id = t.owner_id
                WHERE t.visibility = 'PUBLIC' AND u.disabled_at IS NULL AND u.email_verified_at IS NOT NULL""",
                Integer.class);
        assertThat(total).isEqualTo(expected);
        assertThat(ids).hasSize(total).doesNotHaveDuplicates()
                .doesNotContain(hidden.getId().toString(), linked.getId().toString());
    }

    @Test
    void tripsWithADateGoFirstAndTheOldKindParameterIsIgnored() throws Exception {
        Account owner = fixtures.account();
        Trip recent = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, LocalDate.of(3999, 5, 1));
        Trip older = fixtures.trip(owner, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, LocalDate.of(3998, 5, 1));

        for (String query : List.of("size=2", "size=2&kind=TEMPLATE", "size=2&kind=OTRO")) {
            DocumentContext body = read("/api/v1/public/trips?" + query);
            assertThat(body.<List<String>>read("$.items[*].id")).as(query)
                    .containsExactly(recent.getId().toString(), older.getId().toString());
            // Ni siquiera la plantilla: las ideas son solo las de la cuenta de la plataforma.
            assertThat(body.<List<Boolean>>read("$.items[*].idea")).as(query).containsExactly(false, false);
        }
        // La base de datos es común: no pueden quedarse delante de los viajes de los demás tests.
        jdbc.update("DELETE FROM trip WHERE id IN (?, ?)", recent.getId(), older.getId());
    }

    @Test
    void onlyTheTemplatesOfThePlatformAreIdeas() throws Exception {
        Trip idea = fixtures.trip(fixtures.account(), Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC,
                LocalDate.of(4999, 1, 1));
        jdbc.update("UPDATE trip SET owner_id = ? WHERE id = ?", TripSeeder.AUTHOR_ID, idea.getId());

        DocumentContext body = read("/api/v1/public/trips?size=1");
        assertThat(body.<String>read("$.items[0].id")).isEqualTo(idea.getId().toString());
        assertThat(body.<Boolean>read("$.items[0].idea")).isTrue();
        assertThat(read("/api/v1/public/trips/" + idea.getSlug()).<Boolean>read("$.idea")).isTrue();
        // La base de datos es común: no puede quedarse delante de los viajes de los demás tests.
        jdbc.update("DELETE FROM trip WHERE id = ?", idea.getId());
    }

    @Test
    void eachCardCarriesItsFiguresItsAuthorAndARealStopAsItsPoint() throws Exception {
        Account owner = fixtures.account();
        // La del medio cruza el antimeridiano: una media caería en la otra punta del mundo.
        Trip plain = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, LocalDate.of(3500, 1, 3),
                new At("FJ", 179, -17, 1, null, List.of()), new At("FJ", -179.5, -16, 2, null, List.of()),
                new At("WS", -172, -13, 3, 5, List.of()));
        Trip withPhoto = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, LocalDate.of(3500, 1, 2),
                new At("ES", -2, 43, 1, null, List.of()), new At("ES", -3, 42, 2, null, List.of()),
                new At("ES", -4, 41, 3, null, List.of("/fotos/portada.jpg")));
        Trip empty = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, LocalDate.of(3500, 1, 1));

        MvcTestResult result = mvc.get().uri("/api/v1/public/trips?size=3").exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("max-age=60", "public");
        String raw = result.getResponse().getContentAsString();
        assertThat(raw).doesNotContain(owner.id().toString(), owner.email(), "trace", "ownerId");
        DocumentContext body = JsonPath.parse(raw);

        assertThat(body.<List<String>>read("$.items[*].id")).containsExactly(plain.getId().toString(),
                withPhoto.getId().toString(), empty.getId().toString());
        assertThat(body.<List<Double>>read("$.items[0].point")).containsExactly(-179.5, -16.0);
        assertThat(body.<Integer>read("$.items[0].days")).isEqualTo(5);
        assertThat(body.<Integer>read("$.items[0].stops")).isEqualTo(3);
        assertThat(body.<String>read("$.items[0].authorUsername")).isEqualTo(owner.username());
        assertThat(body.<String>read("$.items[0].authorDisplayName")).isEqualTo("Ana Pública");
        assertThat(body.<String>read("$.items[1].coverSrc")).isEqualTo("/fotos/portada.jpg");
        assertThat(body.<List<Double>>read("$.items[1].point")).containsExactly(-4.0, 41.0);
        assertThat(body.<Object>read("$.items[2].point")).isNull();
        assertThat(body.<Integer>read("$.items[2].stops")).isZero();
        assertThat(body.<Integer>read("$.items[2].days")).isZero();
    }

    @Test
    void disabledAndUnverifiedAccountsAreNotListedAndAnAuthorWithoutUsernameIsNull() throws Exception {
        Account disabled = fixtures.account();
        Account unverified = fixtures.account();
        Account nameless = fixtures.accountWithoutUsername();
        LocalDate date = LocalDate.of(2999, 9, 1);
        Trip ofDisabled = fixtures.trip(disabled, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, date);
        Trip ofUnverified = fixtures.trip(unverified, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, date);
        Trip ofNameless = fixtures.trip(nameless, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, date);
        jdbc.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", disabled.id());
        jdbc.update("UPDATE app_user SET email_verified_at = NULL WHERE id = ?", unverified.id());

        DocumentContext body = read("/api/v1/public/trips?size=100");
        List<String> ids = body.read("$.items[*].id");
        assertThat(ids).contains(ofNameless.getId().toString())
                .doesNotContain(ofDisabled.getId().toString(), ofUnverified.getId().toString());
        int at = ids.indexOf(ofNameless.getId().toString());
        assertThat(body.<Object>read("$.items[" + at + "].authorUsername")).isNull();
        assertThat(body.<Object>read("$.items[" + at + "].authorDisplayName")).isNull();
    }

    @Test
    void pageAndSizeAreValidated() {
        for (String query : List.of("size=0", "size=101", "page=-1", "page=2000000000")) {
            assertThat(mvc.get().uri("/api/v1/public/trips?" + query)).as(query).hasStatus(HttpStatus.BAD_REQUEST);
        }
    }

    @Test
    void aPageCostsTheSameQueriesWhateverItsSizeAndLoadsNoItinerary() throws Exception {
        for (int i = 0; i < 12; i++) {
            fixtures.trip(fixtures.account(), Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, LocalDate.of(2997, 1, 1),
                    At.of("ES", 1), At.of("FR", 2));
        }
        Statistics statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();

        long few = queries(statistics, "/api/v1/public/trips?size=2");
        long many = queries(statistics, "/api/v1/public/trips?size=12");

        // Filas, total, paradas y autores.
        assertThat(many).isEqualTo(few).isLessThanOrEqualTo(4);
        assertThat(statistics.getEntityStatistics(Trip.class.getName()).getLoadCount()).isZero();
        assertThat(statistics.getEntityStatistics(Stop.class.getName()).getLoadCount()).isZero();
    }

    @Test
    void thePublicViewOfATripNamesItsAuthorButTheSharedLinkNeverDoes() throws Exception {
        Account owner = fixtures.account();
        Trip trip = fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, null, At.of("ES", 1));

        DocumentContext view = read("/api/v1/public/trips/" + trip.getSlug());
        assertThat(view.<String>read("$.authorUsername")).isEqualTo(owner.username());
        assertThat(view.<String>read("$.authorDisplayName")).isEqualTo("Ana Pública");

        MvcTestResult link = mvc.post().uri("/api/v1/trips/" + trip.getId() + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, owner.bearer()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"expiry\":\"DAYS_7\"}").exchange();
        assertThat(link).hasStatus(HttpStatus.CREATED);
        String token = JsonPath.read(link.getResponse().getContentAsString(), "$.token");

        for (String path : List.of("/api/v1/public/shared/" + token, "/s/" + token, "/t/" + trip.getSlug())) {
            MvcTestResult result = mvc.get().uri(path).exchange();
            assertThat(result).as(path).hasStatus(HttpStatus.OK);
            assertThat(result.getResponse().getContentAsString()).as(path)
                    .doesNotContain(owner.username(), "Ana Pública", "author", owner.email());
        }
    }

    @Test
    void theSeededTripsAreSignedByTripMap() throws Exception {
        Map<String, Object> view = read("/api/v1/public/trips/islandia-2026").read("$");
        assertThat(view).containsEntry("authorUsername", "tripmap").containsEntry("authorDisplayName", "TripMap");
    }

    private long queries(Statistics statistics, String uri) throws Exception {
        statistics.clear();
        read(uri);
        return statistics.getPrepareStatementCount();
    }

    private DocumentContext read(String uri) throws Exception {
        MvcTestResult result = mvc.get().uri(uri).exchange();
        assertThat(result).as(uri).hasStatus(HttpStatus.OK);
        return JsonPath.parse(result.getResponse().getContentAsString());
    }
}
