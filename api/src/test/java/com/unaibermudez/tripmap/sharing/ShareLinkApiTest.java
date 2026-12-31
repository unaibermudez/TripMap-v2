package com.unaibermudez.tripmap.sharing;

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
 * Los enlaces compartidos de punta a punta: la gestión del dueño y la lectura
 * sin sesión. El punto central: revocar corta el acceso en la petición siguiente.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class ShareLinkApiTest {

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

    @BeforeEach
    void createUsers() {
        owner = token(user("USER"), "USER");
        other = token(user("USER"), "USER");
    }

    @Test
    void aLinkOpensTheTripUntilItIsRevoked() throws Exception {
        String trip = createTrip("LINK");
        MvcTestResult created = createLink(owner, trip, "DAYS_7");
        assertThat(created).hasStatus(HttpStatus.CREATED);
        DocumentContext body = json(created);
        String token = body.read("$.token");
        String linkId = body.read("$.link.id");
        assertThat(token).hasSize(43).matches("[A-Za-z0-9_-]+");
        assertThat(body.<String>read("$.link.status")).isEqualTo("ACTIVE");
        assertThat(Instant.parse(body.read("$.link.expiresAt"))).isAfter(Instant.now().plusSeconds(6 * 86_400));

        // Del token solo se guarda su huella.
        List<String> hashes = jdbc.queryForList("SELECT token_hash FROM share_link WHERE trip_id = ?::uuid",
                String.class, trip);
        assertThat(hashes).containsExactly(ShareLinkService.hash(token));
        assertThat(hashes.get(0)).isNotEqualTo(token);

        MvcTestResult opened = mvc.get().uri("/api/v1/public/shared/" + token).exchange();
        assertThat(opened).hasStatus(HttpStatus.OK);
        assertThat(json(opened).<String>read("$.title")).isEqualTo("Viaje");
        assertThat(opened.getResponse().getHeader("Referrer-Policy")).isEqualTo("no-referrer");
        assertThat(opened.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-cache", "private");

        assertThat(revokeLink(owner, trip, linkId)).hasStatus(HttpStatus.NO_CONTENT);
        // En la petición siguiente, sin esperar a ninguna caché.
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token + "/geometry")).hasStatus(HttpStatus.NOT_FOUND);
        // Revocar otra vez no falla; un enlace que no es del viaje, sí.
        assertThat(revokeLink(owner, trip, linkId)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(revokeLink(owner, trip, UUID.randomUUID().toString())).hasStatus(HttpStatus.NOT_FOUND);

        MvcTestResult listed = listLinks(owner, trip);
        assertThat(json(listed).<List<String>>read("$[*].status")).containsExactly("REVOKED");
        assertThat(listed.getResponse().getContentAsString()).doesNotContain(token);
    }

    @Test
    void anExpiredLinkDoesNotOpenAndShowsAsExpired() throws Exception {
        String trip = createTrip("LINK");
        DocumentContext created = json(createLink(owner, trip, "DAYS_30"));
        String token = created.read("$.token");
        jdbc.update("UPDATE share_link SET expires_at = now() - interval '1 minute' WHERE trip_id = ?::uuid", trip);

        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(json(listLinks(owner, trip)).<List<String>>read("$[*].status")).containsExactly("EXPIRED");
    }

    @Test
    void aLinkNeverExpiresWhenAskedSo() throws Exception {
        String trip = createTrip("LINK");
        DocumentContext created = json(createLink(owner, trip, "NEVER"));
        assertThat(created.<String>read("$.link.expiresAt")).isNull();
        assertThat(mvc.get().uri("/api/v1/public/shared/" + created.read("$.token"))).hasStatus(HttpStatus.OK);
    }

    @Test
    void aPrivateTripDoesNotOpenEvenWithAValidLink() throws Exception {
        String trip = createTrip("PRIVATE");
        String token = json(createLink(owner, trip, "DAYS_7")).read("$.token");
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);

        // Al pasarlo a «por enlace» el mismo enlace abre; no hace falta crear otro.
        assertThat(patchVisibility(owner, trip, "0", "LINK")).hasStatus(HttpStatus.OK);
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.OK);
        assertThat(patchVisibility(owner, trip, "1", "PRIVATE")).hasStatus(HttpStatus.OK);
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void malformedAndUnknownTokensAreThe404() {
        for (String token : List.of("x", "a".repeat(43), "a".repeat(500), "con espacios")) {
            assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        }
    }

    @Test
    void geometryAnswers304WithTheEtagAndStillChecksTheLink() throws Exception {
        String trip = createTrip("LINK");
        DocumentContext created = json(createLink(owner, trip, "DAYS_7"));
        String token = created.read("$.token");

        MvcTestResult first = mvc.get().uri("/api/v1/public/shared/" + token + "/geometry").exchange();
        assertThat(first).hasStatus(HttpStatus.OK);
        String etag = first.getResponse().getHeader(HttpHeaders.ETAG);
        assertThat(etag).isNotNull();
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token + "/geometry")
                .header(HttpHeaders.IF_NONE_MATCH, etag)).hasStatus(HttpStatus.NOT_MODIFIED);

        revokeLink(owner, trip, created.read("$.link.id"));
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token + "/geometry")
                .header(HttpHeaders.IF_NONE_MATCH, etag)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void aTripAllowsTwentyActiveLinks() throws Exception {
        String trip = createTrip("LINK");
        String firstId = null;
        for (int i = 0; i < ShareLinkService.MAX_ACTIVE; i++) {
            DocumentContext created = json(createLink(owner, trip, "DAYS_7"));
            if (firstId == null) {
                firstId = created.read("$.link.id");
            }
        }
        MvcTestResult tooMany = createLink(owner, trip, "DAYS_7");
        assertThat(tooMany).hasStatus(HttpStatus.CONFLICT);
        assertThat(json(tooMany).<Integer>read("$.limit")).isEqualTo(ShareLinkService.MAX_ACTIVE);

        // Los revocados no cuentan.
        revokeLink(owner, trip, firstId);
        assertThat(createLink(owner, trip, "DAYS_7")).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void onlyWhoCanEditManagesTheLinks() throws Exception {
        String privateTrip = createTrip("PRIVATE");
        String publicTrip = createTrip("PUBLIC");

        assertThat(mvc.get().uri("/api/v1/trips/" + privateTrip + "/share-links")).hasStatus(HttpStatus.UNAUTHORIZED);
        // Un viaje privado ajeno no se sabe que existe; uno público se lee pero no se gestiona.
        assertThat(listLinks(other, privateTrip)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(createLink(other, privateTrip, "DAYS_7")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(listLinks(other, publicTrip)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(createLink(other, publicTrip, "DAYS_7")).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(revokeLink(other, publicTrip, UUID.randomUUID().toString())).hasStatus(HttpStatus.FORBIDDEN);

        // Un enlace de otro viaje del mismo dueño no se puede revocar por este.
        String linkOfPublic = json(createLink(owner, publicTrip, "DAYS_7")).read("$.link.id");
        assertThat(revokeLink(owner, privateTrip, linkOfPublic)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(json(listLinks(owner, publicTrip)).<List<String>>read("$[*].status")).containsExactly("ACTIVE");
    }

    @Test
    void anInvalidExpiryIsA400() throws Exception {
        String trip = createTrip("LINK");
        assertThat(mvc.post().uri("/api/v1/trips/" + trip + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).contentType(MediaType.APPLICATION_JSON)
                .content("{\"expiry\":\"FOREVER\"}").exchange()).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(mvc.post().uri("/api/v1/trips/" + trip + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).contentType(MediaType.APPLICATION_JSON)
                .content("{}").exchange()).hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void aTripInTheTrashLosesItsLinksForGood() throws Exception {
        String trip = createTrip("LINK");
        String token = json(createLink(owner, trip, "DAYS_7")).read("$.token");
        assertThat(mvc.delete().uri("/api/v1/trips/" + trip).header(HttpHeaders.AUTHORIZATION, "Bearer " + owner))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/s/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        // Uno que se estaba creando a la vez y entró después del borrado.
        jdbc.update("INSERT INTO share_link (id, trip_id, token_hash) VALUES (gen_random_uuid(), ?::uuid, ?)", trip,
                "h-" + trip);

        // Ni restaurándolo y volviendo a compartirlo: hay que crear uno nuevo.
        assertThat(mvc.post().uri("/api/v1/trips/trash/" + trip + "/restore")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)).hasStatus(HttpStatus.OK);
        jdbc.update("UPDATE trip SET visibility = 'LINK' WHERE id = ?::uuid", trip);
        assertThat(mvc.get().uri("/api/v1/public/shared/" + token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM share_link WHERE trip_id = ?::uuid AND revoked_at IS NULL",
                Long.class, trip)).isZero();
    }

    private String createTrip(String visibility) throws Exception {
        MvcTestResult result = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"visibility\":\"" + visibility + "\"}")
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return json(result).read("$.id");
    }

    private MvcTestResult createLink(String token, String trip, String expiry) {
        return mvc.post().uri("/api/v1/trips/" + trip + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"expiry\":\"" + expiry + "\"}").exchange();
    }

    private MvcTestResult listLinks(String token, String trip) {
        return mvc.get().uri("/api/v1/trips/" + trip + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult revokeLink(String token, String trip, String linkId) {
        return mvc.delete().uri("/api/v1/trips/" + trip + "/share-links/" + linkId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult patchVisibility(String token, String trip, String version, String visibility) {
        return mvc.patch().uri("/api/v1/trips/" + trip).header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header(HttpHeaders.IF_MATCH, "\"" + version + "\"").contentType(MERGE_PATCH)
                .content("{\"visibility\":\"" + visibility + "\"}").exchange();
    }

    private static DocumentContext json(MvcTestResult result) throws Exception {
        return JsonPath.parse(result.getResponse().getContentAsString());
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, "u-" + id + "@example.com", role);
        return id;
    }

    private String token(UUID userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
