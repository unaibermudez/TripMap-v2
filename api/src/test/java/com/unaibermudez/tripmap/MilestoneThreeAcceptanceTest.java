package com.unaibermudez.tripmap;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.json.JsonMapper;

/**
 * El criterio de hecho de M3, solo con peticiones HTTP: un viaje por enlace se ve
 * sin cuenta, al revocar el enlace deja de verse en la misma petición, y alguien
 * duplica una plantilla y la tiene con fechas.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class MilestoneThreeAcceptanceTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JsonMapper json;

    @Test
    void aTripSharedByLinkIsSeenWithoutAnAccountAndStopsBeingSeenTheMomentItIsRevoked() throws Exception {
        String owner = signIn("dueno-" + UUID.randomUUID() + "@example.com");
        MvcTestResult created = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Fin de semana en Bilbao\",\"visibility\":\"LINK\"}")
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        String trip = read(created, "$.id");
        String slug = read(created, "$.slug");

        Map<String, Object> chapter = new LinkedHashMap<>();
        chapter.put("id", null);
        chapter.put("title", "Ría");
        chapter.put("color", "#c2410c");
        chapter.put("stops", List.of(stop("guggenheim", List.of(-2.934, 43.268), null),
                stop("casco-viejo", List.of(-2.923, 43.257), "car")));
        assertThat(mvc.put().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).header(HttpHeaders.IF_MATCH, created.getResponse().getHeader(HttpHeaders.ETAG))
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("chapters", List.of(chapter))))
                .exchange()).hasStatus(HttpStatus.OK);

        // Por su slug no se ve: «por enlace» no es público.
        assertThat(mvc.get().uri("/api/v1/public/trips/" + slug)).hasStatus(HttpStatus.NOT_FOUND);

        MvcTestResult link = mvc.post().uri("/api/v1/trips/" + trip + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).contentType(MediaType.APPLICATION_JSON)
                .content("{\"expiry\":\"DAYS_7\"}").exchange();
        assertThat(link).hasStatus(HttpStatus.CREATED);
        String token = read(link, "$.token");
        String linkId = read(link, "$.link.id");

        // Sin cuenta: el viaje con su itinerario, su geometría y la página con la vista previa.
        MvcTestResult shared = mvc.get().uri("/api/v1/public/shared/" + token).exchange();
        assertThat(shared).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<List<String>>read(shared.getResponse().getContentAsString(),
                "$.itinerary.chapters[*].stops[*].slug")).containsExactly("guggenheim", "casco-viejo");
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token + "/geometry")).hasStatus(HttpStatus.OK);
        MvcTestResult page = mvc.get().uri("/s/" + token).exchange();
        assertThat(page).hasStatus(HttpStatus.OK);
        assertThat(page.getResponse().getContentAsString()).contains("Fin de semana en Bilbao · TripMap");

        // Revocar: la petición siguiente, de cualquiera de las tres formas, ya no lo ve.
        assertThat(mvc.delete().uri("/api/v1/trips/" + trip + "/share-links/" + linkId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token + "/geometry")).hasStatus(HttpStatus.NOT_FOUND);
        MvcTestResult gone = mvc.get().uri("/s/" + token).exchange();
        assertThat(gone).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(gone.getResponse().getContentAsString()).doesNotContain("Bilbao");
    }

    @Test
    void anyoneDuplicatesATemplateFromTheCatalogAndHasItWithDates() throws Exception {
        // La plantilla sale en el catálogo, sin cuenta.
        MvcTestResult catalog = mvc.get().uri("/api/v1/public/catalog").exchange();
        assertThat(catalog).hasStatus(HttpStatus.OK);
        List<String> slugs = JsonPath.read(catalog.getResponse().getContentAsString(), "$.templates[*].slug");
        assertThat(slugs).contains("dolomitas-5-dias");
        List<String> ids = JsonPath.read(catalog.getResponse().getContentAsString(),
                "$.templates[?(@.slug=='dolomitas-5-dias')].id");
        String templateId = ids.get(0);

        String user = signIn("viajero-" + UUID.randomUUID() + "@example.com");
        MvcTestResult copy = mvc.post().uri("/api/v1/trips/" + templateId + "/duplicate")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Mi viaje a las Dolomitas\",\"startDate\":\"2027-06-12\"}").exchange();
        assertThat(copy).hasStatus(HttpStatus.CREATED);
        String id = read(copy, "$.id");
        assertThat(JsonPath.<Boolean>read(copy.getResponse().getContentAsString(), "$.idea")).isFalse();
        assertThat(read(copy, "$.visibility")).isEqualTo("PRIVATE");
        assertThat(read(copy, "$.startDate")).isEqualTo("2027-06-12");

        // Está en Mis viajes, con las 14 paradas de la plantilla, y solo lo ve su dueño.
        MvcTestResult mine = mvc.get().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + user).exchange();
        assertThat(JsonPath.<List<String>>read(mine.getResponse().getContentAsString(), "$.items[*].id")).containsExactly(id);
        assertThat(JsonPath.<Integer>read(mine.getResponse().getContentAsString(), "$.items[0].stopCount")).isEqualTo(14);
        MvcTestResult itinerary = mvc.get().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).exchange();
        assertThat(JsonPath.<List<String>>read(itinerary.getResponse().getContentAsString(), "$.chapters[*].title"))
                .containsExactly("Dolomitas orientales", "Sella y Val Gardena", "Funes y Bolzano");
        assertThat(mvc.get().uri("/api/v1/public/trips/" + read(copy, "$.slug"))).hasStatus(HttpStatus.NOT_FOUND);
        // La copia no entra en el catálogo: es privada y no está destacada.
        assertThat(mvc.get().uri("/api/v1/public/catalog").exchange().getResponse().getContentAsString())
                .doesNotContain("\"Mi viaje a las Dolomitas\"");
    }

    private String signIn(String email) throws Exception {
        String credentials = "{\"email\":\"" + email + "\",\"password\":\"una contraseña larga\"}";
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, "una contraseña larga"))).hasStatus(HttpStatus.ACCEPTED);
        MvcTestResult login = mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(credentials).exchange();
        assertThat(login).hasStatus(HttpStatus.OK);
        return read(login, "$.accessToken");
    }

    private static Map<String, Object> stop(String slug, List<Double> coords, String arrivalMode) {
        Map<String, Object> stop = new LinkedHashMap<>();
        stop.put("id", UUID.randomUUID().toString());
        stop.put("slug", slug);
        stop.put("name", slug);
        stop.put("title", slug);
        stop.put("country", "ES");
        stop.put("coords", coords);
        stop.put("dayStart", 1);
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
