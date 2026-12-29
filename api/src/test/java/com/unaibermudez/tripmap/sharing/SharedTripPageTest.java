package com.unaibermudez.tripmap.sharing;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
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

/** {@code /s/{token}}: la vista previa del enlace y las cabeceras que protegen su secreto. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class SharedTripPageTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Test
    void aValidLinkServesThePageWithItsPreviewAndTheSecretProtections() throws Exception {
        String owner = token(user());
        String trip = createTrip(owner, "LINK", "Viaje <privado> & más");
        String linkToken = createLink(owner, trip);

        MvcTestResult result = mvc.get().uri("/s/" + linkToken).exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        String html = result.getResponse().getContentAsString();
        assertThat(html).contains("<div id=\"root\">")
                .contains("<title>Viaje &lt;privado&gt; &amp; más · TripMap</title>")
                .contains("property=\"og:title\" content=\"Viaje &lt;privado&gt; &amp; más · TripMap\"")
                .contains("property=\"og:url\" content=\"http://localhost/s/" + linkToken + "\"")
                .contains("name=\"robots\" content=\"noindex\"")
                .contains("name=\"referrer\" content=\"no-referrer\"");
        assertThat(result.getResponse().getHeader("Referrer-Policy")).isEqualTo("no-referrer");
        assertThat(result.getResponse().getHeader("X-Robots-Tag")).isEqualTo("noindex");
        assertThat(result.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-cache", "private");
    }

    @Test
    void thePublicPageOfATripDoesNotAskForNoindex() throws Exception {
        String html = mvc.get().uri("/t/islandia-2026").exchange().getResponse().getContentAsString();
        assertThat(html).contains("og:title").doesNotContain("noindex");
    }

    @Test
    void aLinkThatDoesNotWorkGetsThePlainIndexWith404AndTheSameProtections() throws Exception {
        String owner = token(user());
        String trip = createTrip(owner, "LINK", "Secreto");
        String linkToken = createLink(owner, trip);
        String linkId = jdbc.queryForObject("SELECT id::text FROM share_link WHERE trip_id = ?::uuid", String.class, trip);
        assertThat(mvc.delete().uri("/api/v1/trips/" + trip + "/share-links/" + linkId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)).hasStatus(HttpStatus.NO_CONTENT);

        for (String path : List.of("/s/" + linkToken, "/s/no-existe", "/s/" + "a".repeat(43))) {
            MvcTestResult result = mvc.get().uri(path).exchange();
            assertThat(result).hasStatus(HttpStatus.NOT_FOUND);
            String html = result.getResponse().getContentAsString();
            assertThat(html).contains("<title>TripMap</title>").doesNotContain("og:").doesNotContain("Secreto");
            assertThat(result.getResponse().getHeader("Referrer-Policy")).isEqualTo("no-referrer");
            assertThat(result.getResponse().getHeader("X-Robots-Tag")).isEqualTo("noindex");
        }
    }

    @Test
    void aPrivateTripDoesNotPreviewEvenWithAValidLink() throws Exception {
        String owner = token(user());
        String trip = createTrip(owner, "PRIVATE", "Muy privado");
        String linkToken = createLink(owner, trip);
        MvcTestResult result = mvc.get().uri("/s/" + linkToken).exchange();
        assertThat(result).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(result.getResponse().getContentAsString()).doesNotContain("Muy privado");
    }

    @Test
    void theLinkPageIgnoresTheStopAndDoesNotShowItsNameOrPhoto() throws Exception {
        String owner = token(user());
        String trip = createTrip(owner, "LINK", "Por enlace");
        String etag = mvc.get().uri("/api/v1/trips/" + trip).header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .exchange().getResponse().getHeader(HttpHeaders.ETAG);
        String itinerary = """
                {"chapters":[{"id":null,"title":"Uno","color":"#c2410c","stops":[{"id":"%s","slug":"escondite",
                "name":"Escondite","title":"Escondite","country":"ES","coords":[-2.9,43.2],"dayStart":1,"body":"Nuestro sitio",
                "arrivalMode":null,"arrivalVia":[],"photos":[{"src":"/fotos/secreta.jpg","width":800,"height":600}]}]}]}
                """.formatted(UUID.randomUUID());
        assertThat(mvc.put().uri("/api/v1/trips/" + trip + "/itinerary").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .header(HttpHeaders.IF_MATCH, etag).contentType(MediaType.APPLICATION_JSON).content(itinerary))
                .hasStatus(HttpStatus.OK);
        String linkToken = createLink(owner, trip);

        String plain = mvc.get().uri("/s/" + linkToken).exchange().getResponse().getContentAsString();
        String withStop = mvc.get().uri("/s/" + linkToken + "?stop=escondite").exchange().getResponse().getContentAsString();

        assertThat(withStop).isEqualTo(plain).doesNotContain("Escondite").doesNotContain("Nuestro sitio")
                .doesNotContain("twitter:").doesNotContain("canonical");
    }

    private String createTrip(String owner, String visibility, String title) throws Exception {
        MvcTestResult result = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"kind\":\"JOURNEY\",\"visibility\":\"" + visibility + "\"}")
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return JsonPath.read(result.getResponse().getContentAsString(), "$.id");
    }

    private String createLink(String owner, String trip) throws Exception {
        MvcTestResult result = mvc.post().uri("/api/v1/trips/" + trip + "/share-links")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).contentType(MediaType.APPLICATION_JSON)
                .content("{\"expiry\":\"DAYS_7\"}").exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return JsonPath.read(result.getResponse().getContentAsString(), "$.token");
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, "u-" + id + "@example.com");
        return id;
    }

    private String token(UUID userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
