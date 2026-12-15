package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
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

/** Duplicar una plantilla: qué se copia, qué cambia y quién puede. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class DuplicateTripApiTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private TripRepository trips;

    @Autowired
    private RouteSegmentRepository routeSegments;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private UUID userId;
    private String user;
    private String other;

    @BeforeEach
    void createUsers() {
        userId = user("USER");
        user = token(userId, "USER");
        other = token(user("USER"), "USER");
    }

    @Test
    void theCopyIsAPrivateJourneyOfTheUserWithDatesAndItsOwnIds() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        UUID firstStop = template.getChapters().get(0).getStops().get(0).getId();

        MvcTestResult result = duplicate(user, template.getId(), "Mi Ring Road", "2027-06-12");
        assertThat(result).hasStatus(HttpStatus.CREATED);
        DocumentContext body = json(result);
        String id = body.read("$.id");
        assertThat(result.getResponse().getHeader(HttpHeaders.LOCATION)).isEqualTo("/api/v1/trips/" + id);
        assertThat(result.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"0\"");
        assertThat(body.<String>read("$.kind")).isEqualTo("JOURNEY");
        assertThat(body.<String>read("$.visibility")).isEqualTo("PRIVATE");
        assertThat(body.<String>read("$.startDate")).isEqualTo("2027-06-12");
        assertThat(body.<String>read("$.title")).isEqualTo("Mi Ring Road");
        assertThat(body.<String>read("$.slug")).startsWith("mi-ring-road");
        assertThat(body.<Boolean>read("$.featured")).isFalse();
        assertThat(body.<Boolean>read("$.canEdit")).isTrue();

        // Es suyo y apunta a su plantilla.
        assertThat(jdbc.queryForObject("SELECT owner_id::text FROM trip WHERE id = ?::uuid", String.class, id))
                .isEqualTo(userId.toString());
        assertThat(jdbc.queryForObject("SELECT source_trip_id::text FROM trip WHERE id = ?::uuid", String.class, id))
                .isEqualTo(template.getId().toString());

        // El itinerario es el mismo, con otros ids; la plantilla sigue como estaba.
        MvcTestResult itinerary = mvc.get().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).exchange();
        assertThat(itinerary).hasStatus(HttpStatus.OK);
        DocumentContext copy = json(itinerary);
        assertThat(copy.<List<String>>read("$.chapters[*].title")).containsExactly("Sur", "Norte");
        assertThat(copy.<List<String>>read("$.chapters[*].stops[*].slug")).containsExactly("a", "b", "c");
        assertThat(copy.<List<Integer>>read("$.chapters[*].stops[*].dayStart")).containsExactly(1, 2, 3);
        assertThat(copy.<String>read("$.chapters[0].stops[1].body")).isEqualTo("Texto de b");
        assertThat(copy.<List<String>>read("$.chapters[*].stops[*].id")).doesNotContain(firstStop.toString());
        assertThat(copy.<List<String>>read("$.chapters[*].stops[*].id")).doesNotHaveDuplicates();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?::uuid", Long.class,
                template.getId())).isEqualTo(3);
    }

    @Test
    void theComputedSegmentsAreCopiedWithTheirHash() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        String id = json(duplicate(user, template.getId(), "Con tramos", "2027-06-12")).read("$.id");

        List<String> copied = jdbc.queryForList("""
                SELECT rs.input_hash FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?::uuid ORDER BY s.position""", String.class, id);
        List<String> original = jdbc.queryForList("""
                SELECT rs.input_hash FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?::uuid ORDER BY s.position""", String.class, template.getId());
        assertThat(original).hasSize(2);
        assertThat(copied).isEqualTo(original);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?::uuid AND rs.distance_m = 1234""", Long.class, id)).isEqualTo(2);
    }

    @Test
    void aSecondCopyWithTheSameTitleGetsAnotherSlug() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        String first = json(duplicate(user, template.getId(), "Mismo título", "2027-06-12")).read("$.slug");
        String second = json(duplicate(user, template.getId(), "Mismo título", "2027-07-01")).read("$.slug");
        assertThat(second).isNotEqualTo(first);
    }

    @Test
    void aJourneyCannotBeDuplicated() throws Exception {
        Trip journey = trip(Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC);
        MvcTestResult result = duplicate(user, journey.getId(), "Copia", "2027-06-12");
        assertThat(result).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        assertThat(json(result).<String>read("$.type")).isEqualTo("urn:tripmap:problem:not-a-template");
    }

    @Test
    void aTemplateYouCannotReadIsA404AndAnAnonymousCallerA401() throws Exception {
        Trip hidden = template(Trip.Visibility.PRIVATE);
        assertThat(duplicate(user, hidden.getId(), "Copia", "2027-06-12")).hasStatus(HttpStatus.NOT_FOUND);
        Trip link = template(Trip.Visibility.LINK);
        assertThat(duplicate(user, link.getId(), "Copia", "2027-06-12")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.post().uri("/api/v1/trips/" + hidden.getId() + "/duplicate")
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"x\",\"startDate\":\"2027-06-12\"}")
                .exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void theRequestIsValidated() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        assertThat(duplicate(user, template.getId(), "   ", "2027-06-12")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(duplicate(user, template.getId(), "x".repeat(201), "2027-06-12")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(mvc.post().uri("/api/v1/trips/" + template.getId() + "/duplicate")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Sin fecha\"}").exchange()).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(duplicate(user, template.getId(), "Fecha mala", "no-es-una-fecha")).hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void aCopyCountsForTheTripQuota() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        // El tope por defecto es 20: las altas llenan la cuota y la copia número 21 da 409.
        for (int i = 0; i < 20; i++) {
            assertThat(duplicate(user, template.getId(), "Copia " + i, "2027-06-12")).hasStatus(HttpStatus.CREATED);
        }
        MvcTestResult over = duplicate(user, template.getId(), "Una más", "2027-06-12");
        assertThat(over).hasStatus(HttpStatus.CONFLICT);
        assertThat(json(over).<String>read("$.type")).isEqualTo("urn:tripmap:problem:quota-exceeded");
        // Y no deja un viaje a medias.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE owner_id = ?::uuid", Long.class, userId))
                .isEqualTo(20);
        // Otra cuenta tiene su propia cuota.
        assertThat(duplicate(other, template.getId(), "De otra", "2027-06-12")).hasStatus(HttpStatus.CREATED);
    }

    /** Una plantilla de dos capítulos y tres paradas, con dos tramos calculados. */
    private Trip template(Trip.Visibility visibility) {
        Trip trip = trip(Trip.Kind.TEMPLATE, visibility);
        Chapter south = trip.addChapter(0, "Sur", "#c2410c");
        south.setSubtitle("Costa");
        Stop a = south.addStop(UUID.randomUUID(), 0, "a", "A", "Parada A", "IS", point(-21.9, 64.1), 1);
        Stop b = south.addStop(UUID.randomUUID(), 1, "b", "B", "Parada B", "IS", point(-19.0, 63.4), 2);
        b.setBody("Texto de b");
        b.setArrival(Stop.TravelMode.CAR, null);
        Chapter north = trip.addChapter(1, "Norte", "#0f766e");
        Stop c = north.addStop(UUID.randomUUID(), 2, "c", "C", "Parada C", "IS", point(-18.1, 65.7), 3);
        c.setDayEnd(3);
        c.setArrival(Stop.TravelMode.CAR, null);
        trips.saveAndFlush(trip);
        for (Stop stop : List.of(b, c)) {
            RouteSegment segment = new RouteSegment(stop.getId(),
                    WGS84.createLineString(new Coordinate[] {new Coordinate(-20, 64), new Coordinate(-19, 63)}),
                    RouteSegment.Source.OSRM, "hash-" + stop.getSlug(), Instant.now());
            segment.setMetrics(1234.0, 600);
            routeSegments.saveAndFlush(segment);
        }
        return trip;
    }

    private Trip trip(Trip.Kind kind, Trip.Visibility visibility) {
        String slug = "origen-" + UUID.randomUUID();
        Trip trip = new Trip(AUTHOR_ID, slug, "Origen", kind, visibility);
        trip.setDescription("Descripción de origen");
        if (kind == Trip.Kind.JOURNEY) {
            trips.saveAndFlush(trip);
        }
        return trip;
    }

    private static org.locationtech.jts.geom.Point point(double lng, double lat) {
        return WGS84.createPoint(new Coordinate(lng, lat));
    }

    private MvcTestResult duplicate(String token, UUID id, String title, String startDate) {
        return mvc.post().uri("/api/v1/trips/" + id + "/duplicate").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"startDate\":\"" + startDate + "\"}").exchange();
    }

    private static DocumentContext json(MvcTestResult result) throws Exception {
        return JsonPath.parse(result.getResponse().getContentAsString());
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, "u-" + id + "@example.com", role);
        return id;
    }

    private String token(UUID id, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
