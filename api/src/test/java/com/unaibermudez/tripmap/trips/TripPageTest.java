package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Las rutas de la SPA: fallback a index.html y etiquetas Open Graph en /t/{slug}. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class TripPageTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private TripRepository trips;

    @Test
    void injectsOpenGraphTagsForAPublicTrip() throws Exception {
        MvcTestResult result = mvc.get().uri("/t/islandia-2026").exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result.getResponse().getContentType()).startsWith("text/html");
        String html = result.getResponse().getContentAsString();

        assertThat(html).contains("<title>Islandia · TripMap</title>");
        assertThat(html).doesNotContain("<title>TripMap</title>");
        assertThat(html).contains("<meta property=\"og:title\" content=\"Islandia · TripMap\" />");
        // La descripción del viaje, que también es el resumen de su portada.
        assertThat(html).contains("property=\"og:description\" content=\"La vuelta a la isla en once días");
        assertThat(html).contains("property=\"og:type\" content=\"website\"");
        assertThat(html).contains("property=\"og:url\" content=\"http://localhost/t/islandia-2026\"");
        // El Islandia sembrado no lleva fotos, así que no hay og:image.
        assertThat(html).doesNotContain("og:image");
        // Las etiquetas van dentro de la cabecera.
        assertThat(html.indexOf("og:title")).isLessThan(html.indexOf("</head>"));
    }

    @Test
    void escapesHtmlInTheTripTitleAndDescription() throws Exception {
        String slug = "xss-" + UUID.randomUUID();
        Trip trip = new Trip(AUTHOR_ID, slug, "<script>alert(\"1\")</script> $1 \\ & co", Trip.Kind.JOURNEY,
                Trip.Visibility.PUBLIC);
        trip.setDescription("Dice \"hola\" y <b>negrita</b>");
        trips.save(trip);

        String html = mvc.get().uri("/t/" + slug).exchange().getResponse().getContentAsString();

        assertThat(html).doesNotContain("<script>alert");
        assertThat(html).doesNotContain("<b>negrita</b>");
        assertThat(html).contains(
                "<title>&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt; $1 \\ &amp; co · TripMap</title>");
        assertThat(html).contains("content=\"Dice &quot;hola&quot; y &lt;b&gt;negrita&lt;/b&gt;\"");
        // Sin fotos no hay og:image.
        assertThat(html).doesNotContain("og:image");
    }

    @Test
    void withoutDescriptionTheOpenGraphDescriptionCountsStopsAndChapters() throws Exception {
        String slug = "sin-descripcion-" + UUID.randomUUID();
        trips.save(new Trip(AUTHOR_ID, slug, "Sin descripción", Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC));

        String html = mvc.get().uri("/t/" + slug).exchange().getResponse().getContentAsString();

        assertThat(html).contains("property=\"og:description\" content=\"0 paradas en 0 capítulos\"");
    }

    @Test
    void unknownOrNonPublicTripsGetThePlainIndexWith404() throws Exception {
        String slug = "privado-" + UUID.randomUUID();
        trips.save(new Trip(AUTHOR_ID, slug, "Privado", Trip.Kind.JOURNEY, Trip.Visibility.PRIVATE));

        for (String path : List.of("/t/no-existe", "/t/" + slug)) {
            MvcTestResult result = mvc.get().uri(path).exchange();
            assertThat(result).hasStatus(HttpStatus.NOT_FOUND);
            String html = result.getResponse().getContentAsString();
            assertThat(html).contains("<title>TripMap</title>").doesNotContain("og:").doesNotContain("Privado");
        }
    }

    @Test
    void anyOtherRouteFallsBackToIndexHtml() throws Exception {
        for (String path : List.of("/", "/viajes/algo", "/login")) {
            MvcTestResult result = mvc.get().uri(path).exchange();
            assertThat(result).hasStatus(HttpStatus.OK);
            assertThat(result.getResponse().getContentAsString()).contains("<div id=\"root\">");
        }
    }

    @Test
    void serverRoutesAndMissingAssetsAreNotTheSpa() {
        // Fuera de /api/v1/public una ruta desconocida da 401 antes que 404 (AuthApiTest).
        assertThat(mvc.get().uri("/api/v1/public/no-existe")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/assets/no-existe.js")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/actuator/health")).hasStatus(HttpStatus.OK);
        assertThat(mvc.get().uri("/api/v1/public/trips/islandia-2026").accept(MediaType.APPLICATION_JSON))
                .hasStatus(HttpStatus.OK);
    }
}
