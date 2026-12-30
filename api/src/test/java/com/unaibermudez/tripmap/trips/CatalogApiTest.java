package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** El catálogo de la portada: qué viajes entran, cómo se agrupan y qué lleva cada entrada. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class CatalogApiTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TripRepository trips;

    @Autowired
    private RouteSegmentRepository routeSegments;

    @Test
    void theSeededJourneyIsInTheCatalogWithItsFigures() throws Exception {
        MvcTestResult result = mvc.get().uri("/api/v1/public/catalog").exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("max-age=60", "public");

        DocumentContext body = JsonPath.parse(result.getResponse().getContentAsString());
        List<String> slugs = body.read("$.journeys[*].slug");
        assertThat(slugs).contains("islandia-2026");
        int at = slugs.indexOf("islandia-2026");
        assertThat(body.<String>read("$.journeys[" + at + "].startDate")).isEqualTo("2026-04-29");
        assertThat(body.<Integer>read("$.journeys[" + at + "].stops")).isEqualTo(30);
        assertThat(body.<Integer>read("$.journeys[" + at + "].chapters")).isEqualTo(6);
        assertThat(body.<Integer>read("$.journeys[" + at + "].days")).isEqualTo(11);
        // El Islandia sembrado no lleva fotos: sin portada.
        assertThat(body.<Object>read("$.journeys[" + at + "].coverSrc")).isNull();
        assertThat(body.<List<List<Double>>>read("$.journeys[" + at + "].trace")).hasSize(30)
                .allSatisfy(point -> assertThat(point).hasSize(2));
    }

    @Test
    void theElevenInspirationItinerariesAreInTheCatalogWithALandscapeCover() throws Exception {
        DocumentContext body = JsonPath.parse(
                mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString());
        List<String> slugs = body.read("$.templates[*].slug");
        assertThat(slugs).contains("dolomitas-5-dias", "patagonia-14-dias", "oeste-eeuu-15-dias", "noruega-14-dias",
                "australia-16-dias", "namibia-12-dias", "escocia-9-dias", "pirineos-8-dias", "marruecos-10-dias",
                "japon-14-dias", "nueva-zelanda-15-dias");
        for (String slug : List.of("dolomitas-5-dias", "patagonia-14-dias", "oeste-eeuu-15-dias", "noruega-14-dias",
                "australia-16-dias", "namibia-12-dias", "escocia-9-dias", "pirineos-8-dias", "marruecos-10-dias",
                "japon-14-dias", "nueva-zelanda-15-dias")) {
            String entry = "$.templates[" + slugs.indexOf(slug) + "]";
            assertThat(body.<String>read(entry + ".coverSrc")).as(slug).startsWith("/media/");
            assertThat(body.<Integer>read(entry + ".coverWidth")).as(slug)
                    .isGreaterThan(body.<Integer>read(entry + ".coverHeight"));
        }
    }

    @Test
    void theCoverIsALandscapePhotoFromTheStopWithMostPhotos() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Trip trip = new Trip(AUTHOR_ID, "portada-" + tag, "Portada " + tag, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC);
        trip.setFeatured(true);
        Chapter chapter = trip.addChapter(0, "Capítulo", "#c2410c");
        Stop airport = chapter.addStop(UUID.randomUUID(), 0, "aeropuerto", "Aeropuerto", "Aeropuerto", "IS",
                WGS84.createPoint(new Coordinate(-22, 64)), 1);
        airport.setPhotos(List.of(photo("/a.jpg", 1600, 900)));
        Stop falls = chapter.addStop(UUID.randomUUID(), 1, "cascada", "Cascada", "Cascada", "IS",
                WGS84.createPoint(new Coordinate(-20, 64)), 2);
        falls.setPhotos(List.of(photo("/c-vertical.jpg", 900, 1600), photo("/c-ancha.jpg", 1600, 900),
                photo("/c-otra.jpg", 1600, 1000)));
        trips.saveAndFlush(trip);

        DocumentContext body = JsonPath.parse(
                mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString());
        List<String> slugs = body.read("$.journeys[*].slug");
        int at = slugs.indexOf("portada-" + tag);
        assertThat(body.<String>read("$.journeys[" + at + "].coverSrc")).isEqualTo("/c-ancha.jpg");
        assertThat(body.<Integer>read("$.journeys[" + at + "].coverWidth")).isEqualTo(1600);
        assertThat(body.<Integer>read("$.journeys[" + at + "].coverHeight")).isEqualTo(900);
    }

    private static ItineraryDocument.PhotoDoc photo(String src, int width, int height) {
        return new ItineraryDocument.PhotoDoc(src, null, null, width, height, null);
    }

    @Test
    void onlyFeaturedPublicTripsEnterAndTemplatesGoApart() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        save("plantilla-" + tag, "Plantilla " + tag, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, true, 3);
        save("no-destacada-" + tag, "No destacada " + tag, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, false, 3);
        save("privada-" + tag, "Privada " + tag, Trip.Kind.TEMPLATE, Trip.Visibility.PRIVATE, true, 3);
        save("enlace-" + tag, "Enlace " + tag, Trip.Kind.JOURNEY, Trip.Visibility.LINK, true, 3);

        DocumentContext body = JsonPath.parse(
                mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString());
        List<String> templates = body.read("$.templates[*].slug");
        List<String> journeys = body.read("$.journeys[*].slug");
        assertThat(templates).contains("plantilla-" + tag).doesNotContain("no-destacada-" + tag, "privada-" + tag,
                "enlace-" + tag);
        assertThat(journeys).doesNotContain("plantilla-" + tag, "no-destacada-" + tag, "privada-" + tag,
                "enlace-" + tag);

        int at = templates.indexOf("plantilla-" + tag);
        assertThat(body.<String>read("$.templates[" + at + "].startDate")).isNull();
        assertThat(body.<Integer>read("$.templates[" + at + "].days")).isEqualTo(3);
        assertThat(body.<Integer>read("$.templates[" + at + "].stops")).isEqualTo(3);
        assertThat(body.<Integer>read("$.templates[" + at + "].chapters")).isEqualTo(1);
        assertThat(body.<Object>read("$.templates[" + at + "].coverSrc")).isNull();
    }

    @Test
    void aFeaturedTemplateOfAPersonIsNotAnIdea() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        UUID person = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", person, tag + "@example.com");
        save("suya-" + tag, "Suya " + tag, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, true, 1);
        jdbc.update("UPDATE trip SET owner_id = ? WHERE slug = ?", person, "suya-" + tag);

        DocumentContext body = JsonPath.parse(
                mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString());

        assertThat(body.<List<String>>read("$.templates[*].slug")).doesNotContain("suya-" + tag);
        assertThat(body.<List<String>>read("$.journeys[*].slug")).contains("suya-" + tag);
    }

    @Test
    void theRouteFollowsTheStoredSegmentsSimplifiedAndGoesStraightWithoutThem() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Trip trip = new Trip(AUTHOR_ID, "ruta-" + tag, "Ruta " + tag, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC);
        trip.setFeatured(true);
        Chapter chapter = trip.addChapter(0, "Capítulo", "#c2410c");
        List<Stop> stops = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            stops.add(chapter.addStop(UUID.randomUUID(), i, "parada-" + i, "Parada " + i, "Parada " + i, "IS",
                    WGS84.createPoint(new Coordinate(-20 + i, 64)), i + 1));
        }
        trips.saveAndFlush(trip);
        // Solo el primer tramo tiene geometría: sube a una esquina, con un punto de más que no aporta nada.
        routeSegments.saveAndFlush(new RouteSegment(stops.get(1).getId(),
                WGS84.createLineString(new Coordinate[] { new Coordinate(-20, 64), new Coordinate(-19.75, 64.25),
                        new Coordinate(-19.5, 64.500001), new Coordinate(-19, 64) }),
                RouteSegment.Source.OSRM, "h", Instant.now()));
        save("una-parada-" + tag, "Una parada " + tag, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, true, 1);

        DocumentContext body = JsonPath.parse(
                mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString());
        List<String> slugs = body.read("$.journeys[*].slug");
        List<List<Number>> route = body.read("$.journeys[" + slugs.indexOf("ruta-" + tag) + "].route");
        assertThat(route.stream().map(p -> List.of(p.get(0).doubleValue(), p.get(1).doubleValue())).toList())
                .containsExactly(List.of(-20.0, 64.0), List.of(-19.5, 64.5), List.of(-19.0, 64.0),
                        List.of(-18.0, 64.0));
        assertThat(body.<List<?>>read("$.journeys[" + slugs.indexOf("una-parada-" + tag) + "].route")).isEmpty();
    }

    @Test
    void theSeededRoutesStayUnderTenKilobytesPerTrip() throws Exception {
        String json = mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString();
        List<String> slugs = JsonPath.read(json, "$.journeys[*].slug");
        List<List<Number>> route = JsonPath.read(json,
                "$.journeys[" + slugs.indexOf("islandia-2026") + "].route");
        // Sigue la carretera (muchos más puntos que las 30 paradas) sin pesar: unos 18 bytes por punto.
        assertThat(route.size()).isBetween(100, 550);
    }

    @Test
    void templatesAreSortedByTitleIgnoringCase() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        save("b-" + tag, "b " + tag, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, true, 1);
        save("a-" + tag, "A " + tag, Trip.Kind.TEMPLATE, Trip.Visibility.PUBLIC, true, 1);

        List<String> slugs = JsonPath.read(
                mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString(),
                "$.templates[*].slug");
        assertThat(slugs.indexOf("a-" + tag)).isLessThan(slugs.indexOf("b-" + tag));
    }

    @Test
    void theTraceKeepsTheFirstAndLastStopAndNeverExceedsTheLimit() {
        List<Point> points = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            points.add(WGS84.createPoint(new Coordinate(i, i / 2.0)));
        }
        List<List<Double>> trace = CatalogService.trace(points, CatalogService.MAX_TRACE_POINTS);
        assertThat(trace).hasSize(CatalogService.MAX_TRACE_POINTS);
        assertThat(trace.get(0)).containsExactly(0.0, 0.0);
        assertThat(trace.get(trace.size() - 1)).containsExactly(199.0, 99.5);
        // Sin pasarse: un viaje corto se devuelve entero.
        assertThat(CatalogService.trace(points.subList(0, 5), CatalogService.MAX_TRACE_POINTS)).hasSize(5);
        assertThat(CatalogService.trace(List.of(), CatalogService.MAX_TRACE_POINTS)).isEmpty();
    }

    private void save(String slug, String title, Trip.Kind kind, Trip.Visibility visibility, boolean featured,
            int stops) {
        Trip trip = new Trip(AUTHOR_ID, slug, title, kind, visibility);
        trip.setFeatured(featured);
        Chapter chapter = trip.addChapter(0, "Capítulo", "#c2410c");
        for (int i = 0; i < stops; i++) {
            chapter.addStop(UUID.randomUUID(), i, "parada-" + i, "Parada " + i, "Parada " + i, "IS",
                    WGS84.createPoint(new Coordinate(-20 + i, 64)), i + 1);
        }
        trips.saveAndFlush(trip);
    }
}
