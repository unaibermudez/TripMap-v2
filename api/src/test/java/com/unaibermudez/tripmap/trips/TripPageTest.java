package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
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

    private static final String PHOTO_ID = "11111111-2222-3333-4444-555555555555";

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
    void aStopOfAPublicTripGetsItsOwnPreview() throws Exception {
        String slug = "parada-" + UUID.randomUUID();
        savePhotoTrip(slug, Trip.Visibility.PUBLIC);

        MvcTestResult result = mvc.get().uri("/t/" + slug + "?stop=cascada&utm=x").exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        String html = result.getResponse().getContentAsString();
        String image = "http://localhost/media/" + PHOTO_ID + "/w1200";

        assertThat(html)
                .contains("<title>Cascada &quot;A&quot; &lt;b&gt; · Viaje · TripMap</title>")
                .contains("<meta property=\"og:title\" content=\"Cascada &quot;A&quot; &lt;b&gt; · Viaje · TripMap\" />")
                .contains("property=\"og:description\" content=\"Agua y enlace con &lt;script&gt;.\"")
                .contains("property=\"og:url\" content=\"http://localhost/t/" + slug + "?stop=cascada\"")
                .contains("<link rel=\"canonical\" href=\"http://localhost/t/" + slug + "\" />")
                .contains("property=\"og:image\" content=\"" + image + "\"")
                .contains("name=\"twitter:image\" content=\"" + image + "\"")
                .contains("property=\"og:image:width\" content=\"1200\"")
                .contains("property=\"og:image:height\" content=\"900\"")
                .contains("property=\"og:image:alt\" content=\"El salto &amp; la niebla\"")
                .doesNotContain("<script>").doesNotContain("utm");
        // Cada parada es otra URL y ninguna caché puede guardar la página sin la query.
        assertThat(result.getResponse().getHeader("Cache-Control")).contains("no-store");
    }

    @Test
    void aStopWithoutPhotosShowsTheTripPhoto() throws Exception {
        String slug = "sin-foto-" + UUID.randomUUID();
        savePhotoTrip(slug, Trip.Visibility.PUBLIC);

        String html = page("/t/" + slug + "?stop=mirador");

        assertThat(html).contains("<title>Mirador · Viaje · TripMap</title>")
                .contains("property=\"og:description\" content=\"Un alto\"")
                .contains("property=\"og:image\" content=\"http://localhost/media/" + PHOTO_ID + "/w1200\"");
    }

    @Test
    void theCutOfALongStoryDoesNotLeaveHalfALinkNorHalfAnEmoji() throws Exception {
        // Los espacios se quedan en nada: lo que cae en el corte llega a la descripción.
        for (String tail : List.of(" ".repeat(1985) + "[un enlace](https://example.com/largo)", " ".repeat(1998) + "😀")) {
            String slug = "corte-" + UUID.randomUUID();
            Trip trip = new Trip(AUTHOR_ID, slug, "Viaje", Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC);
            addStop(trip.addChapter(0, "Uno", "#2a7f62"), 0, "larga", "Larga", "Larga", "x" + tail, List.of());
            trips.save(trip);

            assertThat(page("/t/" + slug + "?stop=larga")).contains("property=\"og:description\" content=\"x\"");
        }
    }

    @Test
    void anInvalidStopAnswersExactlyLikeTheTrip() throws Exception {
        String slug = "invalida-" + UUID.randomUUID();
        savePhotoTrip(slug, Trip.Visibility.PUBLIC);
        String plain = page("/t/" + slug);

        for (String query : List.of("?stop=no-existe", "?stop=", "?stop", "?stop=cascada&stop=mirador",
                "?stop=cascada,mirador", "?stop=%22%3E%3Cscript%3E", "?stop=%00", "?stop=" + "a".repeat(4000))) {
            MvcTestResult result = mvc.get().uri(URI.create("/t/" + slug + query)).exchange();
            assertThat(result).hasStatus(HttpStatus.OK);
            assertThat(result.getResponse().getContentAsString()).as(query).isEqualTo(plain);
        }
    }

    @Test
    void theStopOfAPrivateTripRevealsNothing() throws Exception {
        String slug = "oculto-" + UUID.randomUUID();
        savePhotoTrip(slug, Trip.Visibility.PRIVATE);

        MvcTestResult result = mvc.get().uri("/t/" + slug + "?stop=cascada").exchange();

        assertThat(result).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(result.getResponse().getContentAsString()).contains("<title>TripMap</title>")
                .doesNotContain("og:").doesNotContain("Cascada").doesNotContain(PHOTO_ID);
    }

    private String page(String path) throws Exception {
        return mvc.get().uri(path).exchange().getResponse().getContentAsString();
    }

    private void savePhotoTrip(String slug, Trip.Visibility visibility) {
        Trip trip = new Trip(AUTHOR_ID, slug, "Viaje", Trip.Kind.JOURNEY, visibility);
        Chapter chapter = trip.addChapter(0, "Uno", "#2a7f62");
        var photo = new ItineraryDocument.PhotoDoc("/media/" + PHOTO_ID + "/large", "El salto & la niebla", null,
                2048, 1536, null);
        addStop(chapter, 0, "mirador", "Mirador", "Un alto", "", List.of());
        addStop(chapter, 1, "cascada", "Cascada \"A\" <b>", "Salto",
                "## **Agua** y [enlace](https://example.com) con <script>.", List.of(photo));
        trips.save(trip);
    }

    private static void addStop(Chapter chapter, int position, String slug, String name, String title, String body,
            List<ItineraryDocument.PhotoDoc> photos) {
        var point = new GeometryFactory(new PrecisionModel(), 4326).createPoint(new Coordinate(-20, 64));
        Stop stop = chapter.addStop(UUID.randomUUID(), position, slug, name, title, "IS", point, 1);
        stop.setBody(body);
        stop.setPhotos(photos);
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
