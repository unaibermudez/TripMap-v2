package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class PublicTripApiTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TripSeeder seeder;

    @Autowired
    private TripRepository trips;

    @Test
    void seedingTwiceKeepsASingleTrip() throws Exception {
        seeder.run(new DefaultApplicationArguments());

        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE slug = 'islandia-2026'", Integer.class))
                .isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop", Integer.class)).isGreaterThanOrEqualTo(30);
        Trip trip = trips.findBySlug("islandia-2026").orElseThrow();
        assertThat(trip.getOwnerId()).isEqualTo(AUTHOR_ID);
        assertThat(trip.isFeatured()).isTrue();
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM route_segment r JOIN stop s ON s.id = r.stop_id WHERE s.trip_id = ?",
                Integer.class, trip.getId())).isEqualTo(29);
    }

    @Test
    void seedingAgainRestoresMissingRoadSegmentsWithoutTouchingTheTrip() throws Exception {
        String sql = "SELECT count(*) FROM route_segment r JOIN stop s ON s.id = r.stop_id "
                + "JOIN trip t ON t.id = s.trip_id WHERE t.slug = 'dolomitas-5-dias'";
        UUID tripId = trips.findBySlug("dolomitas-5-dias").orElseThrow().getId();
        assertThat(jdbc.queryForObject(sql, Integer.class)).isEqualTo(12);

        jdbc.update("DELETE FROM route_segment WHERE stop_id IN (SELECT id FROM stop WHERE trip_id = ?)", tripId);
        assertThat(jdbc.queryForObject(sql, Integer.class)).isZero();

        seeder.run(new DefaultApplicationArguments());

        assertThat(jdbc.queryForObject(sql, Integer.class)).isEqualTo(12);
        assertThat(trips.findBySlug("dolomitas-5-dias").orElseThrow().getId()).isEqualTo(tripId);
    }

    @Test
    void returnsIslandiaWithItsItinerary() throws Exception {
        DocumentContext json = get("/api/v1/public/trips/islandia-2026");

        assertThat(json.<String>read("$.slug")).isEqualTo("islandia-2026");
        assertThat(json.<String>read("$.title")).isEqualTo("Islandia");
        // Es de la cuenta de la plataforma, pero no es una plantilla: no es una idea.
        assertThat(json.<Boolean>read("$.idea")).isFalse();
        assertThat(json.<String>read("$.startDate")).isEqualTo("2026-04-29");
        assertThat(json.<Boolean>read("$.featured")).isTrue();
        assertThat(json.<List<?>>read("$.itinerary.chapters")).hasSize(6);
        assertThat(json.<List<?>>read("$.itinerary.chapters[*].stops[*].id")).hasSize(30);
        assertThat(json.<String>read("$.itinerary.chapters[0].stops[0].slug")).isEqualTo("keflavik");
        assertThat(json.<Double>read("$.itinerary.chapters[0].stops[0].coords[0]")).isEqualTo(-22.5442);
        assertThat(json.<Object>read("$.itinerary.chapters[0].stops[0].arrivalMode")).isNull();
        assertThat(json.<List<?>>read("$.itinerary.chapters[*].stops[*].photos[*]")).isEmpty();
        assertThat(json.<String>read("$.itinerary.chapters[0].stops[1].arrivalMode")).isEqualTo("car");
        assertThat(json.<Integer>read("$.itinerary.chapters[0].stops[1].dayEnd")).isEqualTo(2);
    }

    @Test
    void returnsOneLineStringPerSegmentInLngLatOrder() throws Exception {
        MvcTestResult result = mvc.get().uri("/api/v1/public/trips/islandia-2026/geometry").exchange();
        assertThat(result).hasStatus(HttpStatus.OK)
                .hasHeader(HttpHeaders.CACHE_CONTROL, "max-age=300, must-revalidate, public");
        DocumentContext json = JsonPath.parse(result.getResponse().getContentAsString());

        assertThat(json.<String>read("$.type")).isEqualTo("FeatureCollection");
        assertThat(json.<List<?>>read("$.features")).hasSize(29);
        assertThat(json.<String>read("$.features[0].geometry.type")).isEqualTo("LineString");
        assertThat(json.<String>read("$.features[0].properties.source")).isEqualTo("OSRM");
        assertThat(json.<String>read("$.features[0].properties.stopId")).isNotBlank();
        // Keflavík a Hveragerði: la longitud (negativa en Islandia) va primero.
        assertThat(json.<Double>read("$.features[0].geometry.coordinates[0][0]")).isBetween(-23.0, -21.0);
        assertThat(json.<Double>read("$.features[0].geometry.coordinates[0][1]")).isBetween(63.0, 65.0);
    }

    private DocumentContext get(String path) throws Exception {
        MvcTestResult result = mvc.get().uri(path).exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        return JsonPath.parse(result.getResponse().getContentAsString());
    }
    @Test
    void geometryAnswers304WhenTheEtagMatches() {
        String etag = mvc.get().uri("/api/v1/public/trips/islandia-2026/geometry").exchange().getResponse()
                .getHeader(HttpHeaders.ETAG);
        assertThat(etag).startsWith("W/\"");

        assertThat(mvc.get().uri("/api/v1/public/trips/islandia-2026/geometry")
                .header(HttpHeaders.IF_NONE_MATCH, etag))
                .hasStatus(HttpStatus.NOT_MODIFIED)
                .hasHeader(HttpHeaders.ETAG, etag);
        assertThat(mvc.get().uri("/api/v1/public/trips/islandia-2026/geometry")
                .header(HttpHeaders.IF_NONE_MATCH, "W/\"otro\""))
                .hasStatus(HttpStatus.OK);
    }

    @Test
    void unknownSlugIsA404ProblemDetail() {
        for (String path : new String[] {"/api/v1/public/trips/no-existe", "/api/v1/public/trips/no-existe/geometry"}) {
            assertThat(mvc.get().uri(path))
                    .hasStatus(HttpStatus.NOT_FOUND)
                    .bodyJson()
                    .extractingPath("$.status")
                    .isEqualTo(404);
        }
    }

    @Test
    void nonPublicTripsAreHidden() {
        // Por enlace tampoco sale por su slug: solo se abre con el token de un enlace.
        for (Trip.Visibility visibility : List.of(Trip.Visibility.PRIVATE, Trip.Visibility.LINK)) {
            String slug = "oculto-" + UUID.randomUUID();
            trips.save(new Trip(AUTHOR_ID, slug, "Oculto", Trip.Kind.JOURNEY, visibility));

            assertThat(mvc.get().uri("/api/v1/public/trips/" + slug)).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(mvc.get().uri("/api/v1/public/trips/" + slug + "/geometry")).hasStatus(HttpStatus.NOT_FOUND);
        }
    }
}
