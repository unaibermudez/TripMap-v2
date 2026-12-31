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

/**
 * El CRUD de «Mis viajes» y la autorización de {@link TripAccessPolicy} de
 * punta a punta. Los usuarios se insertan en la base de datos y el token se
 * firma con el mismo codificador que usa la API.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class TripApiTest {

    private static final MediaType MERGE_PATCH = MediaType.parseMediaType("application/merge-patch+json");

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private String owner;
    private String other;
    private String admin;

    @BeforeEach
    void createUsers() {
        owner = token(user("USER"), "USER");
        other = token(user("USER"), "USER");
        admin = token(user("ADMIN"), "ADMIN");
    }

    @Test
    void theOwnerCreatesReadsListsUpdatesAndDeletes() throws Exception {
        MvcTestResult created = create(owner, """
                {"title":"Japón en primavera","description":"Con Kioto",
                 "startDate":"2027-04-01","visibility":"PRIVATE"}""");
        assertThat(created).hasStatus(HttpStatus.CREATED);
        DocumentContext body = json(created);
        String id = body.read("$.id");
        assertThat(created.getResponse().getHeader(HttpHeaders.LOCATION)).isEqualTo("/api/v1/trips/" + id);
        assertThat(created.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"0\"");
        assertThat(body.<String>read("$.slug")).startsWith("japon-en-primavera");
        assertThat(body.<String>read("$.startDate")).isEqualTo("2027-04-01");
        assertThat(body.<Boolean>read("$.featured")).isFalse();
        assertThat(body.<Integer>read("$.version")).isZero();

        MvcTestResult read = get(owner, id);
        assertThat(read).hasStatus(HttpStatus.OK);
        assertThat(read.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"0\"");
        assertThat(json(read).<String>read("$.description")).isEqualTo("Con Kioto");

        MvcTestResult listed = list(owner);
        assertThat(listed).hasStatus(HttpStatus.OK);
        assertThat(json(listed).<List<String>>read("$.items[*].id")).containsExactly(id);
        assertThat(json(listed).<Integer>read("$.items[0].stopCount")).isZero();
        assertThat(json(listed).<Integer>read("$.totalItems")).isEqualTo(1);

        MvcTestResult patched = patch(owner, id, "\"0\"", """
                {"title":"Japón","description":null,"visibility":"PUBLIC"}""");
        assertThat(patched).hasStatus(HttpStatus.OK);
        assertThat(patched.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"1\"");
        DocumentContext updated = json(patched);
        assertThat(updated.<String>read("$.title")).isEqualTo("Japón");
        assertThat(updated.<String>read("$.description")).isNull();
        assertThat(updated.<String>read("$.visibility")).isEqualTo("PUBLIC");
        // Lo que no viene en el parche no cambia, y el slug no se regenera.
        assertThat(updated.<String>read("$.startDate")).isEqualTo("2027-04-01");
        assertThat(updated.<String>read("$.slug")).isEqualTo(body.<String>read("$.slug"));
        assertThat(Instant.parse(updated.read("$.updatedAt")))
                .isAfterOrEqualTo(Instant.parse(body.read("$.updatedAt")));

        assertThat(delete(owner, id)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(get(owner, id)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(json(list(owner)).<List<String>>read("$.items")).isEmpty();
    }

    @Test
    void deletingForeverCascadesToTheItinerary() throws Exception {
        String id = createdId(owner, "PRIVATE");
        UUID chapter = UUID.randomUUID();
        jdbc.update("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (?, ?::uuid, 0, 'C', '#112233')",
                chapter, id);
        jdbc.update("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start)
                VALUES (?, ?::uuid, ?, 0, 'a', 'A', 'A', 'IS', ST_GeogFromText('POINT(-21.9 64.1)'), 1)""",
                UUID.randomUUID(), id, chapter);
        assertThat(json(list(owner)).<Integer>read("$.items[0].stopCount")).isEqualTo(1);

        assertThat(delete(owner, id)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(delete(owner, "trash/" + id)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?::uuid", Integer.class, id))
                .isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM chapter WHERE trip_id = ?::uuid", Integer.class, id))
                .isZero();
    }

    @Test
    void anotherUserGets404OnPrivateAndLinkTrips() throws Exception {
        for (String visibility : List.of("PRIVATE", "LINK")) {
            String id = createdId(owner, visibility);

            MvcTestResult read = get(other, id);
            assertThat(read).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(read.getResponse().getContentType()).isEqualTo("application/problem+json");
            assertThat(patch(other, id, "\"0\"", "{\"title\":\"Mío\"}")).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(delete(other, id)).hasStatus(HttpStatus.NOT_FOUND);
            // Ni siquiera sin If-Match: el 404 va antes que el 428.
            assertThat(patch(other, id, null, "{}")).hasStatus(HttpStatus.NOT_FOUND);

            // La respuesta es la misma que para un viaje que no existe.
            MvcTestResult missing = get(other, UUID.randomUUID().toString());
            assertThat(json(missing).<String>read("$.detail")).isEqualTo(json(read).<String>read("$.detail"));
            assertThat(get(owner, id)).hasStatus(HttpStatus.OK);
        }
    }

    @Test
    void anotherUserReadsAPublicTripButGets403WhenEditing() throws Exception {
        String id = createdId(owner, "PUBLIC");

        assertThat(get(other, id)).hasStatus(HttpStatus.OK);
        // canEdit sale de TripAccessPolicy: el dueño y el administrador editan, un ajeno no.
        assertThat(json(get(other, id)).<Boolean>read("$.canEdit")).isFalse();
        assertThat(json(get(owner, id)).<Boolean>read("$.canEdit")).isTrue();
        assertThat(json(get(admin, id)).<Boolean>read("$.canEdit")).isTrue();
        MvcTestResult patched = patch(other, id, "\"0\"", "{\"title\":\"Mío\"}");
        assertThat(patched).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(patched.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(delete(other, id)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(json(get(owner, id)).<String>read("$.title")).isEqualTo("Viaje");
    }

    @Test
    void anAdminCanDoEverythingIncludingFeaturing() throws Exception {
        String id = createdId(owner, "PRIVATE");

        assertThat(get(admin, id)).hasStatus(HttpStatus.OK);
        MvcTestResult patched = patch(admin, id, "\"0\"", "{\"title\":\"Revisado\",\"featured\":true}");
        assertThat(patched).hasStatus(HttpStatus.OK);
        assertThat(json(patched).<Boolean>read("$.featured")).isTrue();
        assertThat(delete(admin, id)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(get(owner, id)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void theOwnerCannotFeatureTheirOwnTrip() throws Exception {
        String id = createdId(owner, "PUBLIC");

        assertThat(patch(owner, id, "\"0\"", "{\"featured\":true}")).hasStatus(HttpStatus.FORBIDDEN);
        // Al crear, featured se ignora.
        MvcTestResult created = create(owner, """
                {"title":"Destacado","visibility":"PUBLIC","featured":true}""");
        assertThat(created).hasStatus(HttpStatus.CREATED);
        assertThat(created.getResponse().getContentAsString()).contains("\"featured\":false");
    }

    @Test
    void anonymousRequestsGet401() throws Exception {
        String id = createdId(owner, "PUBLIC");

        assertThat(mvc.get().uri("/api/v1/trips")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri("/api/v1/trips/" + id)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/v1/trips").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.patch().uri("/api/v1/trips/" + id).contentType(MERGE_PATCH).content("{}"))
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.delete().uri("/api/v1/trips/" + id)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void patchNeedsTheCurrentVersionInIfMatch() throws Exception {
        String id = createdId(owner, "PRIVATE");

        MvcTestResult missing = patch(owner, id, null, "{\"title\":\"Otro\"}");
        assertThat(missing).hasStatus(HttpStatus.PRECONDITION_REQUIRED);
        assertThat(missing.getResponse().getContentType()).isEqualTo("application/problem+json");

        assertThat(patch(owner, id, "\"0\"", "{\"title\":\"Uno\"}")).hasStatus(HttpStatus.OK);
        MvcTestResult stale = patch(owner, id, "\"0\"", "{\"title\":\"Dos\"}");
        assertThat(stale).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(stale.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(patch(owner, id, "*", "{\"title\":\"Dos\"}")).hasStatus(HttpStatus.PRECONDITION_FAILED);

        // La forma débil también vale, y application/json igual que merge-patch.
        assertThat(mvc.patch().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .header(HttpHeaders.IF_MATCH, "W/\"1\"").contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Dos\"}")).hasStatus(HttpStatus.OK);
        assertThat(json(get(owner, id)).<String>read("$.title")).isEqualTo("Dos");
    }

    @Test
    void slugsAreUniqueWithANumericSuffix() throws Exception {
        String title = "Ruta " + UUID.randomUUID();
        String base = TripService.slugify(title);
        String body = "{\"title\":\"" + title + "\",\"visibility\":\"PRIVATE\"}";

        assertThat(json(create(owner, body)).<String>read("$.slug")).isEqualTo(base);
        assertThat(json(create(other, body)).<String>read("$.slug")).isEqualTo(base + "-2");
        assertThat(json(create(owner, body)).<String>read("$.slug")).isEqualTo(base + "-3");
    }

    @Test
    void theSlugOfTheDefaultTitleIsRebuiltWhenTheTripStopsBeingPrivate() throws Exception {
        String base = "Ruta " + UUID.randomUUID();
        String holder = json(create(other, "{\"title\":\"" + base + "\",\"visibility\":\"PRIVATE\"}")).read("$.slug");
        create(other, untitled());
        DocumentContext created = json(create(owner, untitled()));
        String id = created.read("$.id");
        String initial = created.read("$.slug");
        assertThat(initial).matches("viaje-sin-titulo-\\d+");

        // Una pausa a media palabra guarda un título a medias: en privado no toca el slug.
        DocumentContext half = json(patch(owner, id, "\"0\"", "{\"title\":\"Rut\"}"));
        assertThat(half.<String>read("$.slug")).isEqualTo(initial);
        DocumentContext whole = json(patch(owner, id, "\"1\"", "{\"title\":\"" + base + "\"}"));
        assertThat(whole.<String>read("$.slug")).isEqualTo(initial);

        // Al publicar sale del título de ese momento, con sufijo porque choca con el de otro viaje.
        MvcTestResult published = patch(owner, id, "\"2\"", "{\"visibility\":\"LINK\"}");
        assertThat(published).hasStatus(HttpStatus.OK);
        assertThat(published.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"3\"");
        assertThat(json(published).<String>read("$.slug")).isEqualTo(holder + "-2");
        assertThat(json(get(owner, id)).<String>read("$.slug")).isEqualTo(holder + "-2");

        // Ni volver a privado, ni cambiar el título, ni publicar otra vez lo mueven.
        patch(owner, id, "\"3\"", "{\"visibility\":\"PRIVATE\"}");
        patch(owner, id, "\"4\"", "{\"title\":\"Otro nombre\"}");
        DocumentContext again = json(patch(owner, id, "\"5\"", "{\"visibility\":\"PUBLIC\"}"));
        assertThat(again.<String>read("$.slug")).isEqualTo(holder + "-2");
    }

    @Test
    void publishingAndRenamingAtOnceTakesTheNewTitle() throws Exception {
        String id = json(create(owner, untitled())).read("$.id");
        String title = "Ruta " + UUID.randomUUID();

        DocumentContext patched = json(patch(owner, id, "\"0\"",
                "{\"visibility\":\"PUBLIC\",\"title\":\"" + title + "\"}"));

        String base = TripService.slugify(title);
        assertThat(patched.<String>read("$.slug")).isEqualTo(base);
    }

    @Test
    void theSlugStaysWhenPublishedWithTheDefaultTitle() throws Exception {
        DocumentContext created = json(create(owner, untitled()));
        String id = created.read("$.id");

        DocumentContext published = json(patch(owner, id, "\"0\"", "{\"visibility\":\"PUBLIC\"}"));
        DocumentContext renamed = json(patch(owner, id, "\"1\"", "{\"title\":\"Ya con nombre\"}"));

        assertThat(published.<String>read("$.slug")).isEqualTo(created.<String>read("$.slug"));
        assertThat(renamed.<String>read("$.slug")).isEqualTo(created.<String>read("$.slug"));
    }

    private static String untitled() {
        return "{\"title\":\"" + TripService.DEFAULT_TITLE + "\",\"visibility\":\"PRIVATE\"}";
    }

    @Test
    void slugifyStripsAccentsAndSymbols() throws Exception {
        assertThat(TripService.slugify("  Islandia: ¡Ring Road 2026!  ")).isEqualTo("islandia-ring-road-2026");
        assertThat(TripService.slugify("Niño & Ñandú")).isEqualTo("nino-nandu");
        assertThat(TripService.slugify("東京")).isEqualTo("viaje");
        assertThat(TripService.slugify("a".repeat(150))).hasSize(TripService.MAX_SLUG_BASE);
    }

    @Test
    void anOldTemplateOfAPersonTakesADateAndIsNotAnIdea() throws Exception {
        String id = createdId(owner, "PRIVATE");
        jdbc.update("UPDATE trip SET kind = 'TEMPLATE' WHERE id = ?::uuid", id);

        MvcTestResult patched = patch(owner, id, "\"0\"", "{\"startDate\":\"2027-01-01\"}");

        assertThat(patched).hasStatus(HttpStatus.OK);
        assertThat(json(patched).<String>read("$.startDate")).isEqualTo("2027-01-01");
        assertThat(json(patched).<Boolean>read("$.idea")).isFalse();
    }

    /** Una pestaña abierta con la web anterior todavía manda el tipo. */
    @Test
    void theOldTripTypeIsIgnoredOnCreationAndRefusedOnPatch() throws Exception {
        MvcTestResult created = create(owner, """
                {"title":"Antigua","kind":"TEMPLATE","startDate":"2027-01-01","visibility":"PRIVATE"}""");
        assertThat(created).hasStatus(HttpStatus.CREATED);
        assertThat(created.getResponse().getContentAsString()).doesNotContain("\"kind\"");
        String id = json(created).read("$.id");
        assertThat(jdbc.queryForObject("SELECT kind FROM trip WHERE id = ?::uuid", String.class, id))
                .isEqualTo("JOURNEY");

        assertViolation(patch(owner, id, "\"0\"", "{\"kind\":\"TEMPLATE\"}"), "/kind", "unknown-property");
    }

    @Test
    void invalidBodiesAreProblemDetailsWithPointers() throws Exception {
        assertViolation(create(owner, "{\"title\":\"  \",\"visibility\":\"PRIVATE\"}"),
                "/title", "not-blank");

        String id = createdId(owner, "PRIVATE");
        assertViolation(patch(owner, id, "\"0\"", "{\"title\":\"\"}"), "/title", "not-blank");
        assertViolation(patch(owner, id, "\"0\"", "{\"title\":null}"), "/title", "type");
        assertViolation(patch(owner, id, "\"0\"", "{\"title\":\"" + "x".repeat(201) + "\"}"), "/title", "size");
        assertViolation(patch(owner, id, "\"0\"", "{\"visibility\":\"SECRETO\"}"), "/visibility", "invalid-value");
        assertViolation(patch(owner, id, "\"0\"", "{\"startDate\":\"mañana\"}"), "/startDate", "type");
        assertViolation(patch(owner, id, "\"0\"", "{\"slug\":\"otro\"}"), "/slug", "unknown-property");
        assertViolation(patch(owner, id, "\"0\"", "[]"), "", "type");
        // Nada de lo inválido se ha guardado.
        assertThat(json(get(owner, id)).<Integer>read("$.version")).isZero();
    }

    @Test
    void theListOnlyHasMyTripsNewestFirstAndPaginated() throws Exception {
        String first = createdId(owner, "PRIVATE");
        String second = createdId(owner, "PUBLIC");
        String third = createdId(owner, "LINK");
        createdId(other, "PUBLIC");
        // Tocar el primero lo pone delante.
        assertThat(patch(owner, first, "\"0\"", "{\"title\":\"Tocado\"}")).hasStatus(HttpStatus.OK);

        DocumentContext all = json(list(owner));
        assertThat(all.<List<String>>read("$.items[*].id")).containsExactly(first, third, second);
        assertThat(all.<Integer>read("$.totalItems")).isEqualTo(3);

        DocumentContext page = json(mvc.get().uri("/api/v1/trips?page=1&size=2")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).exchange());
        assertThat(page.<List<String>>read("$.items[*].id")).containsExactly(second);
        assertThat(page.<Integer>read("$.page")).isEqualTo(1);
        assertThat(page.<Integer>read("$.size")).isEqualTo(2);

        assertThat(mvc.get().uri("/api/v1/trips?size=500").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner))
                .hasStatus(HttpStatus.BAD_REQUEST);
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, "u-" + id + "@example.com", role);
        return id;
    }

    private String token(UUID userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .subject(userId.toString())
                .issuedAt(now)
                .expiresAt(now.plusSeconds(600))
                .claim("roles", List.of(role))
                .build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }

    private MvcTestResult create(String token, String body) {
        return mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private String createdId(String token, String visibility) {
        MvcTestResult result = create(token,
                "{\"title\":\"Viaje\",\"visibility\":\"" + visibility + "\"}");
        assertThat(result).hasStatus(HttpStatus.CREATED);
        try {
            return json(result).read("$.id");
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private MvcTestResult list(String token) {
        return mvc.get().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult get(String token, String id) {
        return mvc.get().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult patch(String token, String id, String ifMatch, String body) {
        var request = mvc.patch().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MERGE_PATCH).content(body);
        if (ifMatch != null) {
            request = request.header(HttpHeaders.IF_MATCH, ifMatch);
        }
        return request.exchange();
    }

    private MvcTestResult delete(String token, String id) {
        return mvc.delete().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .exchange();
    }

    private static DocumentContext json(MvcTestResult result) throws Exception {
        return JsonPath.parse(result.getResponse().getContentAsString());
    }

    private static void assertViolation(MvcTestResult result, String pointer, String code) throws Exception {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        DocumentContext body = json(result);
        assertThat(body.<String>read("$.type")).isEqualTo("urn:tripmap:problem:invalid-request");
        assertThat(body.<List<String>>read("$.errors[*].pointer")).contains(pointer);
        assertThat(body.<List<String>>read("$.errors[*].code")).contains(code);
    }
}
