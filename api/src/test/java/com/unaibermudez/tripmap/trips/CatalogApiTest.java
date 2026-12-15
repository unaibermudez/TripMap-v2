package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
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
    private TripRepository trips;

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
        // La foto de la tarjeta es una apaisada de la parada con más fotos (Þingvellir, con seis).
        assertThat(body.<String>read("$.journeys[" + at + "].coverSrc")).isEqualTo("/photos/islandia/thingvellir-1.jpg");
        assertThat(body.<Integer>read("$.journeys[" + at + "].coverWidth"))
                .isGreaterThan(body.<Integer>read("$.journeys[" + at + "].coverHeight"));
        assertThat(body.<List<List<Double>>>read("$.journeys[" + at + "].trace")).hasSize(30)
                .allSatisfy(point -> assertThat(point).hasSize(2));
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
