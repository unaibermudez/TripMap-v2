package com.unaibermudez.tripmap;

import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.jayway.jsonpath.JsonPath;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.json.JsonMapper;

/**
 * El criterio de hecho de M2, solo con peticiones HTTP: una persona crea un
 * viaje público, busca lugares (Nominatim simulado con WireMock), guarda un
 * itinerario de 3 capítulos y 10 paradas con las coordenadas de la búsqueda,
 * lo lee de vuelta y por la API pública, y un PUT con la versión vieja da 412.
 */
@SpringBootTest(properties = "tripmap.geocoding.min-interval=10ms")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class MilestoneTwoAcceptanceTest {

    private static final WireMockServer NOMINATIM = new WireMockServer(options().dynamicPort());

    static {
        NOMINATIM.start();
    }

    @DynamicPropertySource
    static void nominatim(DynamicPropertyRegistry registry) {
        registry.add("tripmap.geocoding.base-url", () -> "http://localhost:" + NOMINATIM.port());
        registry.add("tripmap.geocoding.user-agent", () -> "TripMapTest/1 (+https://example.com)");
    }

    @AfterAll
    static void stop() {
        NOMINATIM.stop();
    }

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JsonMapper json;

    @Test
    void anEditorCanBuildAThreeChapterTenStopTripFromGeocodedPlacesAndReadItBack() throws Exception {
        String token = signInWithPassword("editor-" + UUID.randomUUID() + "@example.com");
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("[{\"lat\":\"64.1466\",\"lon\":\"-21.9426\","
                + "\"name\":\"Reikiavik\",\"display_name\":\"Reikiavik, Islandia\","
                + "\"address\":{\"country_code\":\"is\"}}]")));

        MvcTestResult created = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Vuelta a Islandia\",\"kind\":\"JOURNEY\",\"visibility\":\"PUBLIC\"}").exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        String trip = read(created, "$.id");
        String slug = read(created, "$.slug");
        String initialEtag = created.getResponse().getHeader(HttpHeaders.ETAG);

        // Una búsqueda devuelve [lng, lat], que se usa tal cual en la parada.
        MvcTestResult found = mvc.get().uri("/api/v1/geocode?q=Reikiavik")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
        assertThat(found).hasStatus(HttpStatus.OK);
        List<Double> coords = JsonPath.read(found.getResponse().getContentAsString(), "$[0].coords");
        assertThat(coords).containsExactly(-21.9426, 64.1466);
        String country = read(found, "$[0].country");
        assertThat(country).isEqualTo("IS");

        // 3 capítulos nuevos (sin id) y 10 paradas con slug; la primera, la de la búsqueda.
        List<Map<String, Object>> chapters = new ArrayList<>();
        List<String> slugs = new ArrayList<>();
        int number = 0;
        for (int c = 0; c < 3; c++) {
            List<Map<String, Object>> stops = new ArrayList<>();
            int count = c == 0 ? 4 : 3;
            for (int s = 0; s < count; s++) {
                number++;
                String stopSlug = "parada-" + number;
                slugs.add(stopSlug);
                List<Double> at = number == 1 ? coords : List.of(-21.0 + number * 0.5, 63.5 + number * 0.1);
                stops.add(stop(stopSlug, at, country, number, number == 1 ? null : "car"));
            }
            Map<String, Object> chapter = new LinkedHashMap<>();
            chapter.put("id", null);
            chapter.put("title", "Capítulo " + (c + 1));
            chapter.put("color", "#c2410c");
            chapter.put("stops", stops);
            chapters.add(chapter);
        }
        String body = json.writeValueAsString(Map.of("chapters", chapters));

        MvcTestResult saved = put(token, trip, initialEtag, body);
        assertThat(saved).hasStatus(HttpStatus.OK);
        String etag = saved.getResponse().getHeader(HttpHeaders.ETAG);
        assertThat(etag).isNotBlank().isNotEqualTo(initialEtag);
        assertThat(JsonPath.<List<String>>read(saved.getResponse().getContentAsString(), "$.chapters[*].id"))
                .allSatisfy(id -> assertThat(id).isNotBlank());

        // GET devuelve lo mismo y en orden.
        MvcTestResult read = mvc.get().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
        assertThat(read).hasStatus(HttpStatus.OK);
        assertThat(read.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo(etag);
        String stored = read.getResponse().getContentAsString();
        assertThat(JsonPath.<List<String>>read(stored, "$.chapters[*].title"))
                .containsExactly("Capítulo 1", "Capítulo 2", "Capítulo 3");
        assertThat(JsonPath.<List<String>>read(stored, "$.chapters[*].stops[*].slug")).containsExactlyElementsOf(slugs);
        assertThat(JsonPath.<List<Double>>read(stored, "$.chapters[0].stops[0].coords")).containsExactly(-21.9426, 64.1466);

        // La API pública lo sirve con sus 10 paradas.
        MvcTestResult published = mvc.get().uri("/api/v1/public/trips/" + slug).exchange();
        assertThat(published).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<List<String>>read(published.getResponse().getContentAsString(),
                "$.itinerary.chapters[*].stops[*].slug")).hasSize(10).containsExactlyElementsOf(slugs);

        // Un segundo PUT con la versión de antes de guardar llega tarde.
        assertThat(put(token, trip, initialEtag, body)).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(put(token, trip, etag, body)).hasStatus(HttpStatus.OK);
    }

    private MvcTestResult put(String token, String trip, String ifMatch, String body) {
        return mvc.put().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).header(HttpHeaders.IF_MATCH, ifMatch)
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private String signInWithPassword(String email) throws Exception {
        String credentials = "{\"email\":\"" + email + "\",\"password\":\"una contraseña larga\"}";
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, "una contraseña larga"))).hasStatus(HttpStatus.ACCEPTED);
        MvcTestResult login = mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(credentials).exchange();
        assertThat(login).hasStatus(HttpStatus.OK);
        return read(login, "$.accessToken");
    }

    private static Map<String, Object> stop(String slug, List<Double> coords, String country, int day,
            String arrivalMode) {
        Map<String, Object> stop = new LinkedHashMap<>();
        stop.put("id", UUID.randomUUID().toString());
        stop.put("slug", slug);
        stop.put("name", slug);
        stop.put("title", slug);
        stop.put("country", country);
        stop.put("coords", coords);
        stop.put("dayStart", day);
        stop.put("body", "");
        stop.put("arrivalMode", arrivalMode);
        stop.put("arrivalVia", List.of());
        stop.put("photos", List.of());
        return stop;
    }

    private static String read(MvcTestResult result, String path) throws Exception {
        return JsonPath.read(result.getResponse().getContentAsString(), path);
    }
}
