package com.unaibermudez.tripmap.ingest;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.json.JsonMapper;

/** Las propuestas de parada: autorización, el trabajo con un Nominatim simulado y la regeneración. */
@SpringBootTest(properties = {"tripmap.geocoding.min-interval=10ms", "tripmap.jobs.poll=false"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class StopProposalApiTest {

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
    private StopProposals proposals;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private JwtEncoder encoder;
    @Autowired
    private JsonMapper json;
    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @BeforeEach
    void nominatimKnowsEverywhere() {
        NOMINATIM.resetAll();
        jdbc.update("DELETE FROM reverse_geocode_cache");
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(okJson(
                "{\"name\":\"Lugar\",\"display_name\":\"Lugar, Islandia\","
                        + "\"address\":{\"town\":\"Lugar\",\"country_code\":\"is\"}}")));
    }

    @Test
    void onlyWhoCanEditAsksForOrReadsTheProposals() throws Exception {
        UUID owner = user();
        String trip = createTrip(token(owner), "PUBLIC");

        assertThat(ask(null, trip)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(read(null, trip)).hasStatus(HttpStatus.UNAUTHORIZED);
        // El viaje es público: el otro lo lee, pero no lo edita.
        String other = token(user());
        assertThat(ask(other, trip)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(read(other, trip)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM job WHERE payload->>'tripId' = ?", Integer.class,
                trip)).isZero();
        // Uno privado, ni se sabe que existe.
        String hidden = createTrip(token(owner), "PRIVATE");
        assertThat(ask(other, hidden)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(read(other, hidden)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(ask(other, UUID.randomUUID().toString())).hasStatus(HttpStatus.NOT_FOUND);

        // El dueño: 404 hasta que pide el lote; luego 202 con el lote en PENDING y un trabajo en cola.
        String ownerToken = token(owner);
        assertThat(read(ownerToken, trip)).hasStatus(HttpStatus.NOT_FOUND);
        MvcTestResult accepted = ask(ownerToken, trip);
        assertThat(accepted).hasStatus(HttpStatus.ACCEPTED);
        DocumentContext body = JsonPath.parse(accepted.getResponse().getContentAsString());
        assertThat(body.<String>read("$.status")).isEqualTo("PENDING");
        assertThat(body.<List<?>>read("$.proposals")).isEmpty();
        ask(ownerToken, trip);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM job WHERE payload->>'tripId' = ?", Integer.class,
                trip)).isEqualTo(1);
    }

    @Test
    void theJobTurnsTheFixturePhotosIntoNamedProposalsInTimeOrder() throws Exception {
        UUID owner = user();
        String ownerToken = token(owner);
        String trip = createTrip(ownerToken, "PRIVATE");
        loadFixture(owner, UUID.fromString(trip));
        PhotoClusters expected = clusterer(trip);
        assertThat(expected.groups()).isNotEmpty();

        ask(ownerToken, trip);
        runJob(trip);

        DocumentContext body = JsonPath.parse(read(ownerToken, trip).getResponse().getContentAsString());
        assertThat(body.<String>read("$.status")).isEqualTo("READY");
        assertThat(body.<String>read("$.finishedAt")).isNotNull();
        assertThat(body.<Integer>read("$.photosWithoutGps")).isEqualTo(expected.withoutGps().size());
        assertThat(body.<Integer>read("$.photosNoise")).isEqualTo(expected.noise().size());
        assertThat(body.<List<?>>read("$.proposals")).hasSize(expected.groups().size());
        for (int i = 0; i < expected.groups().size(); i++) {
            PhotoGroup group = expected.groups().get(i);
            String at = "$.proposals[" + i + "]";
            assertThat(body.<Integer>read(at + ".position")).isEqualTo(i);
            assertThat(body.<String>read(at + ".name")).isEqualTo("Lugar");
            assertThat(body.<String>read(at + ".country")).isEqualTo("IS");
            assertThat(body.<String>read(at + ".status")).isEqualTo("PENDING");
            assertThat(body.<List<String>>read(at + ".photoIds"))
                    .containsExactlyElementsOf(group.photoIds().stream().map(UUID::toString).toList());
            assertThat(body.<Double>read(at + ".lat")).isCloseTo(group.lat(), org.assertj.core.data.Offset.offset(1e-9));
        }
    }

    @Test
    void askingAgainReplacesPendingProposalsAndKeepsTheDecidedOnes() throws Exception {
        UUID owner = user();
        String ownerToken = token(owner);
        String trip = createTrip(ownerToken, "PRIVATE");
        loadFixture(owner, UUID.fromString(trip));
        ask(ownerToken, trip);
        runJob(trip);
        int total = clusterer(trip).groups().size();
        UUID batch = jdbc.queryForObject("SELECT id FROM stop_proposal_batch WHERE trip_id = ?", UUID.class,
                UUID.fromString(trip));
        UUID decided = jdbc.queryForObject("SELECT id FROM stop_proposal WHERE batch_id = ? AND position = 0",
                UUID.class, batch);
        jdbc.update("UPDATE stop_proposal SET status = 'DISCARDED' WHERE id = ?", decided);

        MvcTestResult again = ask(ownerToken, trip);
        // Mientras se genera, el lote es el mismo y sigue enseñando lo que había.
        assertThat(JsonPath.<String>read(again.getResponse().getContentAsString(), "$.status")).isEqualTo("PENDING");
        assertThat(JsonPath.<String>read(again.getResponse().getContentAsString(), "$.id"))
                .isEqualTo(batch.toString());
        runJob(trip);

        DocumentContext body = JsonPath.parse(read(ownerToken, trip).getResponse().getContentAsString());
        assertThat(body.<String>read("$.status")).isEqualTo("READY");
        assertThat(body.<List<?>>read("$.proposals")).hasSize(total);
        assertThat(body.<List<String>>read("$.proposals[?(@.status == 'DISCARDED')].id"))
                .containsExactly(decided.toString());
        assertThat(body.<List<Integer>>read("$.proposals[*].position"))
                .containsExactlyElementsOf(java.util.stream.IntStream.range(0, total).boxed().toList());
    }

    @Test
    void aTripWithoutPhotosGetsAReadyBatchWithNoProposals() throws Exception {
        String ownerToken = token(user());
        String trip = createTrip(ownerToken, "PRIVATE");

        ask(ownerToken, trip);
        runJob(trip);

        DocumentContext body = JsonPath.parse(read(ownerToken, trip).getResponse().getContentAsString());
        assertThat(body.<String>read("$.status")).isEqualTo("READY");
        assertThat(body.<List<?>>read("$.proposals")).isEmpty();
        assertThat(body.<Integer>read("$.photosWithoutGps")).isZero();
    }

    @Test
    void aGeocodingFailureMarksTheBatchFailedAndTheJobIsRetried() throws Exception {
        UUID owner = user();
        String ownerToken = token(owner);
        String trip = createTrip(ownerToken, "PRIVATE");
        loadFixture(owner, UUID.fromString(trip));
        NOMINATIM.resetAll();
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(aResponse().withStatus(500)));
        ask(ownerToken, trip);

        assertThatThrownBy(() -> runJob(trip)).isInstanceOf(RuntimeException.class);

        assertThat(JsonPath.<String>read(read(ownerToken, trip).getResponse().getContentAsString(), "$.status"))
                .isEqualTo("FAILED");
    }

    private void runJob(String trip) {
        proposals.handle(json.writeValueAsString(new StopProposals.ProposalJob(UUID.fromString(trip))));
    }

    private PhotoClusters clusterer(String trip) {
        return clusterer.cluster(UUID.fromString(trip));
    }

    @Autowired
    private PhotoClusterer clusterer;

    private void loadFixture(UUID owner, UUID trip) throws IOException {
        List<String> lines = Files.readAllLines(Path.of("src/test/resources/fixtures/photos.csv"),
                StandardCharsets.UTF_8);
        for (String line : lines.subList(1, lines.size())) {
            String[] f = line.split(",", -1);
            jdbc.update("""
                    INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, taken_at, gps_lat, gps_lng)
                    VALUES (?, ?, ?, 10, 10, 100, ?, ?, ?)""", UUID.randomUUID(), trip, owner,
                    f[2].isEmpty() ? null : Timestamp.valueOf(LocalDateTime.parse(f[2])),
                    f[0].isEmpty() ? null : Double.valueOf(f[0]), f[1].isEmpty() ? null : Double.valueOf(f[1]));
        }
    }

    private MvcTestResult ask(String token, String trip) {
        var request = mvc.post().uri("/api/v1/trips/{id}/stop-proposals", trip);
        return (token == null ? request : request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)).exchange();
    }

    private MvcTestResult read(String token, String trip) {
        var request = mvc.get().uri("/api/v1/trips/{id}/stop-proposals", trip);
        return (token == null ? request : request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)).exchange();
    }

    private String createTrip(String token, String visibility) throws Exception {
        MvcTestResult result = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"" + visibility + "\"}")
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return JsonPath.parse(result.getResponse().getContentAsString()).read("$.id");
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
