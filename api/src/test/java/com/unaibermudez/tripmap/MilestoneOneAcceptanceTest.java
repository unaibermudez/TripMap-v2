package com.unaibermudez.tripmap;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.identity.FakeGoogle;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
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
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.util.UriComponents;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.web.util.UriUtils;
import tools.jackson.databind.json.JsonMapper;

/**
 * El criterio de hecho de M1, solo con peticiones HTTP: una persona entra con
 * contraseña y otra con Google (simulado con WireMock), la primera crea un
 * viaje con paradas, la segunda recibe 404 al leerlo mientras es privado y
 * 403 al editarlo cuando es público, y un PUT con versión vieja da 412.
 */
@SpringBootTest(properties = {
        "tripmap.google.client-id=" + FakeGoogle.CLIENT_ID,
        "tripmap.google.client-secret=" + FakeGoogle.CLIENT_SECRET})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class MilestoneOneAcceptanceTest {

    private static final String REFRESH_COOKIE = "tripmap_refresh";
    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String CSRF_VALUE = "tripmap";

    @DynamicPropertySource
    static void google(DynamicPropertyRegistry registry) {
        registry.add("tripmap.google.issuer-uri", () -> FakeGoogle.instance().issuer());
    }

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JsonMapper json;

    @Test
    void onePersonWithAPasswordAndAnotherWithGoogleShareTheApiAsThePlanSays() throws Exception {
        String alice = signInWithPassword("alice-" + UUID.randomUUID() + "@example.com");
        String bobEmail = "bob-" + UUID.randomUUID() + "@example.com";
        String bob = signInWithGoogle("google-" + UUID.randomUUID(), bobEmail);
        assertThat(read(mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + bob).exchange(),
                "$.email")).isEqualTo(bobEmail);

        // Alice crea un viaje privado y le pone paradas.
        MvcTestResult created = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + alice)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Islandia en coche\",\"kind\":\"JOURNEY\",\"visibility\":\"PRIVATE\"}")
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        String trip = read(created, "$.id");
        MvcTestResult saved = putItinerary(alice, trip, created.getResponse().getHeader(HttpHeaders.ETAG));
        assertThat(saved).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<List<String>>read(saved.getResponse().getContentAsString(),
                "$.chapters[*].stops[*].slug")).containsExactly("reikiavik", "vik");
        String afterStops = saved.getResponse().getHeader(HttpHeaders.ETAG);

        // Bob no sabe que existe.
        assertThat(get(bob, "/api/v1/trips/" + trip)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(get(bob, "/api/v1/trips/" + trip + "/itinerary")).hasStatus(HttpStatus.NOT_FOUND);

        // Alice lo hace público: Bob lo lee, pero no lo puede editar.
        MvcTestResult published = mvc.patch().uri("/api/v1/trips/" + trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + alice).header(HttpHeaders.IF_MATCH, afterStops)
                .contentType(MediaType.parseMediaType("application/merge-patch+json"))
                .content("{\"visibility\":\"PUBLIC\"}").exchange();
        assertThat(published).hasStatus(HttpStatus.OK);
        String current = published.getResponse().getHeader(HttpHeaders.ETAG);
        assertThat(get(bob, "/api/v1/trips/" + trip + "/itinerary")).hasStatus(HttpStatus.OK);
        assertThat(putItinerary(bob, trip, current)).hasStatus(HttpStatus.FORBIDDEN);

        // Un PUT con la versión de antes de publicarlo llega tarde.
        assertThat(putItinerary(alice, trip, afterStops)).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(get(alice, "/api/v1/trips/" + trip).getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo(current);
    }

    /** Alta y login con contraseña; devuelve el token de acceso. */
    private String signInWithPassword(String email) throws Exception {
        String credentials = "{\"email\":\"" + email + "\",\"password\":\"una contraseña larga\"}";
        assertThat(mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, "una contraseña larga"))).hasStatus(HttpStatus.ACCEPTED);
        MvcTestResult login = mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(credentials).exchange();
        assertThat(login).hasStatus(HttpStatus.OK);
        return read(login, "$.accessToken");
    }

    /**
     * El baile con Google como lo haría el navegador: ida a la autorización,
     * vuelta al callback con el {@code state} y la sesión de la ida, y la SPA
     * pide su token con la cookie de refresh.
     */
    private String signInWithGoogle(String subject, String email) throws Exception {
        MvcTestResult start = mvc.get().uri("/oauth2/authorization/google").exchange();
        assertThat(start).hasStatus(HttpStatus.FOUND);
        UriComponents authorize = UriComponentsBuilder.fromUriString(start.getResponse().getRedirectedUrl()).build();
        MockHttpSession session = (MockHttpSession) start.getRequest().getSession(false);
        assertThat(session).isNotNull();

        FakeGoogle.instance().willAuthenticate(decoded(authorize, "nonce"), subject, email, true);
        MvcTestResult back = mvc.get().uri("/login/oauth2/code/google")
                .param("code", "codigo-" + UUID.randomUUID())
                .param("state", decoded(authorize, "state"))
                .session(session)
                .exchange();
        assertThat(back).hasStatus(HttpStatus.FOUND);
        assertThat(back.getResponse().getRedirectedUrl()).endsWith("/auth/callback");
        Cookie refresh = back.getResponse().getCookie(REFRESH_COOKIE);
        assertThat(refresh).isNotNull();

        MvcTestResult token = mvc.post().uri("/api/v1/auth/refresh").header(CSRF_HEADER, CSRF_VALUE)
                .cookie(new Cookie(REFRESH_COOKIE, refresh.getValue())).exchange();
        assertThat(token).hasStatus(HttpStatus.OK);
        return read(token, "$.accessToken");
    }

    private MvcTestResult get(String token, String uri) {
        return mvc.get().uri(uri).header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult putItinerary(String token, String trip, String ifMatch) {
        Map<String, Object> chapter = new LinkedHashMap<>();
        chapter.put("id", null);
        chapter.put("title", "Costa sur");
        chapter.put("color", "#c2410c");
        chapter.put("stops", List.of(stop("reikiavik", -21.94, 64.14, null), stop("vik", -19.01, 63.42, "car")));
        return mvc.put().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).header(HttpHeaders.IF_MATCH, ifMatch)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("chapters", List.of(chapter)))).exchange();
    }

    private static Map<String, Object> stop(String slug, double lng, double lat, String arrivalMode) {
        Map<String, Object> stop = new LinkedHashMap<>();
        stop.put("id", UUID.randomUUID().toString());
        stop.put("slug", slug);
        stop.put("name", slug);
        stop.put("title", slug);
        stop.put("country", "IS");
        stop.put("coords", List.of(lng, lat));
        stop.put("dayStart", 1);
        stop.put("body", "");
        stop.put("arrivalMode", arrivalMode);
        stop.put("arrivalVia", List.of());
        stop.put("photos", List.of());
        return stop;
    }

    private static String decoded(UriComponents uri, String name) {
        return UriUtils.decode(uri.getQueryParams().getFirst(name), StandardCharsets.UTF_8);
    }

    private static String read(MvcTestResult result, String path) throws Exception {
        return JsonPath.read(result.getResponse().getContentAsString(), path);
    }
}
