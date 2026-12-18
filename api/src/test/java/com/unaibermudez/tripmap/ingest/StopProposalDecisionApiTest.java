package com.unaibermudez.tripmap.ingest;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.json.JsonMapper;

/** Aceptar, corregir y descartar propuestas: la parada en el itinerario, el If-Match y los estados. */
@SpringBootTest(properties = {"tripmap.geocoding.min-interval=10ms", "tripmap.jobs.poll=false"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class StopProposalDecisionApiTest {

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

    @Test
    void acceptingAddsTheStopWithItsPhotosAndMarksTheProposalAccepted() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PRIVATE");
        UUID proposal = proposal(trip, owner, "Reikiavik", "IS", LocalDateTime.of(2024, 6, 1, 10, 0), 3);
        String etag = etag(token, trip);

        MvcTestResult result = accept(token, trip, proposal, etag, null);

        assertThat(result).hasStatus(HttpStatus.OK);
        String newEtag = result.getResponse().getHeader(HttpHeaders.ETAG);
        assertThat(newEtag).isNotNull().isNotEqualTo(etag).isEqualTo(etag(token, trip));
        DocumentContext body = JsonPath.parse(result.getResponse().getContentAsString());
        String stopId = body.read("$.stopId");
        // Sin capítulos, se crea uno; la primera parada no tiene llegada.
        assertThat(body.<List<?>>read("$.itinerary.chapters")).hasSize(1);
        String stop = "$.itinerary.chapters[0].stops[0]";
        assertThat(body.<String>read(stop + ".id")).isEqualTo(stopId);
        assertThat(body.<String>read(stop + ".name")).isEqualTo("Reikiavik");
        assertThat(body.<String>read(stop + ".title")).isEqualTo("Reikiavik");
        assertThat(body.<String>read(stop + ".slug")).isEqualTo("reikiavik");
        assertThat(body.<String>read(stop + ".country")).isEqualTo("IS");
        assertThat(body.<List<Double>>read(stop + ".coords")).containsExactly(-21.9, 64.1);
        assertThat(body.<Integer>read(stop + ".dayStart")).isEqualTo(1);
        assertThat(body.<String>read(stop + ".arrivalMode")).isNull();
        List<UUID> photoIds = photoIds(proposal);
        assertThat(body.<List<String>>read(stop + ".photos[*].src"))
                .containsExactlyElementsOf(photoIds.stream().map(id -> "/media/" + id + "/large").toList());
        assertThat(body.<List<String>>read(stop + ".photos[*].date")).containsOnly("2024-06-01");
        assertThat(jdbc.queryForMap("SELECT status, stop_id FROM stop_proposal WHERE id = ?", proposal))
                .containsEntry("status", "ACCEPTED").containsEntry("stop_id", UUID.fromString(stopId));

        // Aceptarla otra vez, aunque sea con el ETag bueno: 409.
        assertThat(accept(token, trip, proposal, newEtag, null)).hasStatus(HttpStatus.CONFLICT);
        assertThat(discard(token, trip, proposal)).hasStatus(HttpStatus.CONFLICT);
    }

    @Test
    void photosThatDoNotFitInTheStopAreKeptAsUnplaced() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PRIVATE");
        UUID proposal = proposal(trip, owner, "Lugar", "IS", LocalDateTime.of(2024, 6, 1, 10, 0), 52);

        MvcTestResult result = accept(token, trip, proposal, etag(token, trip), null);

        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<List<?>>read(result.getResponse().getContentAsString(),
                "$.itinerary.chapters[0].stops[0].photos")).hasSize(50);
        List<UUID> unplaced = jdbc.query("SELECT unnest(unplaced_photo_ids) FROM stop_proposal WHERE id = ?",
                (rs, i) -> rs.getObject(1, UUID.class), proposal);
        assertThat(unplaced).containsExactlyElementsOf(photoIds(proposal).subList(50, 52));
    }

    @Test
    void correctingAppliesTheFieldsAndProposalsGoInTimeOrder() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PRIVATE");
        jdbc.update("UPDATE trip SET start_date = ? WHERE id = ?", LocalDate.of(2024, 6, 1), trip);
        UUID late = proposal(trip, owner, "Vik", "IS", LocalDateTime.of(2024, 6, 5, 9, 0), 1);
        UUID early = proposal(trip, owner, null, null, LocalDateTime.of(2024, 6, 3, 9, 0), 2);

        DocumentContext first = JsonPath.parse(accept(token, trip, late, etag(token, trip), null)
                .getResponse().getContentAsString());
        assertThat(first.<Integer>read("$.itinerary.chapters[0].stops[0].dayStart")).isEqualTo(5);
        String chapter = first.read("$.itinerary.chapters[0].id");

        String correction = "{\"name\":\"Selfoss\",\"country\":\"IS\",\"lat\":63.93,\"lng\":-21.0,"
                + "\"chapterId\":\"" + chapter + "\",\"dayEnd\":4}";
        MvcTestResult result = accept(token, trip, early, etag(token, trip), correction);

        assertThat(result).hasStatus(HttpStatus.OK);
        DocumentContext body = JsonPath.parse(result.getResponse().getContentAsString());
        // Las fotos de la primera son anteriores: va delante, y la que era primera ahora necesita llegada.
        String stop = "$.itinerary.chapters[0].stops[0]";
        assertThat(body.<String>read(stop + ".id")).isEqualTo(body.read("$.stopId"));
        assertThat(body.<String>read(stop + ".name")).isEqualTo("Selfoss");
        assertThat(body.<List<Double>>read(stop + ".coords")).containsExactly(-21.0, 63.93);
        assertThat(body.<Integer>read(stop + ".dayStart")).isEqualTo(3);
        assertThat(body.<Integer>read(stop + ".dayEnd")).isEqualTo(4);
        assertThat(body.<String>read("$.itinerary.chapters[0].stops[1].name")).isEqualTo("Vik");
        assertThat(body.<String>read("$.itinerary.chapters[0].stops[1].arrivalMode")).isEqualTo("car");
    }

    @Test
    void aBadCorrectionIs422WithPointersToTheBody() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PRIVATE");
        // Sin país en la propuesta ni parada anterior de la que heredarlo.
        UUID proposal = proposal(trip, owner, "Lugar", null, LocalDateTime.of(2024, 6, 1, 10, 0), 1);

        MvcTestResult result = accept(token, trip, proposal, etag(token, trip), "{\"lat\":95,\"lng\":0}");

        assertThat(result).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        DocumentContext body = JsonPath.parse(result.getResponse().getContentAsString());
        assertThat(body.<List<String>>read("$.errors[*].pointer")).containsExactlyInAnyOrder("/country", "/lat");
        assertThat(result = accept(token, trip, proposal, etag(token, trip), "{\"lat\":10}"))
                .hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        assertThat(JsonPath.<List<String>>read(result.getResponse().getContentAsString(), "$.errors[*].pointer"))
                .containsExactly("/lng");
        assertThat(status(proposal)).isEqualTo("PENDING");
    }

    @Test
    void aStaleOrMissingEtagChangesNothing() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PRIVATE");
        UUID proposal = proposal(trip, owner, "Lugar", "IS", null, 1);
        String etag = etag(token, trip);
        jdbc.update("UPDATE trip SET version = version + 1 WHERE id = ?", trip);
        String itinerary = mvc.get().uri("/api/v1/trips/{id}/itinerary", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange().getResponse().getContentAsString();

        assertThat(accept(token, trip, proposal, etag, null)).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(accept(token, trip, proposal, null, null)).hasStatus(HttpStatus.PRECONDITION_REQUIRED);

        assertThat(status(proposal)).isEqualTo("PENDING");
        assertThat(mvc.get().uri("/api/v1/trips/{id}/itinerary", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange().getResponse().getContentAsString())
                .isEqualTo(itinerary);
    }

    @Test
    void onlyWhoEditsTheTripCanDecideAndOnlyOnItsOwnProposals() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PUBLIC");
        UUID proposal = proposal(trip, owner, "Lugar", "IS", null, 1);
        String etag = etag(token, trip);
        String reader = token(user());

        assertThat(accept(null, trip, proposal, etag, null)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(discard(null, trip, proposal)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(accept(reader, trip, proposal, etag, null)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(discard(reader, trip, proposal)).hasStatus(HttpStatus.FORBIDDEN);
        // La propuesta de otro viaje, aunque el viaje de la ruta sea tuyo: 404.
        UUID mine = createTrip(token, "PRIVATE");
        assertThat(accept(token, mine, proposal, etag(token, mine), null)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(discard(token, mine, proposal)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(status(proposal)).isEqualTo("PENDING");

        assertThat(discard(token, trip, proposal)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(status(proposal)).isEqualTo("DISCARDED");
        assertThat(etag(token, trip)).isEqualTo(etag);
        assertThat(discard(token, trip, proposal)).hasStatus(HttpStatus.CONFLICT);
        assertThat(accept(token, trip, proposal, etag, null)).hasStatus(HttpStatus.CONFLICT);
    }

    @Test
    void deletedPhotosDropOutOfTheProposals() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PRIVATE");
        UUID partial = proposal(trip, owner, "Uno", "IS", LocalDateTime.of(2024, 6, 1, 10, 0), 2);
        UUID empty = proposal(trip, owner, "Dos", "IS", LocalDateTime.of(2024, 6, 2, 10, 0), 1);
        List<UUID> kept = photoIds(partial);
        jdbc.update("DELETE FROM photo WHERE id = ?", kept.getFirst());
        jdbc.update("DELETE FROM photo WHERE id = ?", photoIds(empty).getFirst());

        DocumentContext batch = JsonPath.parse(mvc.get().uri("/api/v1/trips/{id}/stop-proposals", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange().getResponse().getContentAsString());
        assertThat(batch.<List<String>>read("$.proposals[*].id")).containsExactly(partial.toString());
        assertThat(batch.<List<String>>read("$.proposals[0].photoIds")).containsExactly(kept.get(1).toString());

        assertThat(accept(token, trip, empty, etag(token, trip), null)).hasStatus(HttpStatus.NOT_FOUND);
        MvcTestResult accepted = accept(token, trip, partial, etag(token, trip), null);
        assertThat(accepted).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<List<String>>read(accepted.getResponse().getContentAsString(),
                "$.itinerary.chapters[0].stops[0].photos[*].src"))
                .containsExactly("/media/" + kept.get(1) + "/large");
    }

    @Test
    void aFailedJobDoesNotMarkFailedABatchAskedForAgainMeanwhile() throws Exception {
        UUID owner = user();
        String token = token(owner);
        UUID trip = createTrip(token, "PRIVATE");
        jdbc.update("DELETE FROM reverse_geocode_cache");
        photo(trip, owner, LocalDateTime.of(2024, 6, 1, 10, 0));
        photo(trip, owner, LocalDateTime.of(2024, 6, 1, 10, 5));
        photo(trip, owner, LocalDateTime.of(2024, 6, 1, 10, 10));
        assertThat(mvc.post().uri("/api/v1/trips/{id}/stop-proposals", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange()).hasStatus(HttpStatus.ACCEPTED);
        NOMINATIM.resetAll();
        NOMINATIM.stubFor(get(urlPathEqualTo("/reverse")).willReturn(aResponse().withStatus(500)));
        // Mientras el trabajo pregunta a Nominatim, otro POST vuelve a pedir el lote.
        NOMINATIM.addMockServiceRequestListener((request, response) -> jdbc.update(
                "UPDATE stop_proposal_batch SET created_at = created_at + interval '1 second' WHERE trip_id = ?",
                trip));
        try {
            assertThatThrownBy(() -> proposals.handle(json.writeValueAsString(new StopProposals.ProposalJob(trip))))
                    .isInstanceOf(RuntimeException.class);
        } finally {
            NOMINATIM.resetAll();
        }

        assertThat(jdbc.queryForObject("SELECT status FROM stop_proposal_batch WHERE trip_id = ?", String.class,
                trip)).isEqualTo("PENDING");
    }

    private MvcTestResult accept(String token, UUID trip, UUID proposal, String ifMatch, String body) {
        var request = mvc.post().uri("/api/v1/trips/{id}/stop-proposals/{p}/accept", trip, proposal);
        if (token != null) {
            request = request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token);
        }
        if (ifMatch != null) {
            request = request.header(HttpHeaders.IF_MATCH, ifMatch);
        }
        if (body != null) {
            request = request.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return request.exchange();
    }

    private MvcTestResult discard(String token, UUID trip, UUID proposal) {
        var request = mvc.post().uri("/api/v1/trips/{id}/stop-proposals/{p}/discard", trip, proposal);
        return (token == null ? request : request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token)).exchange();
    }

    private String etag(String token, UUID trip) {
        return mvc.get().uri("/api/v1/trips/{id}/itinerary", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange().getResponse()
                .getHeader(HttpHeaders.ETAG);
    }

    private String status(UUID proposal) {
        return jdbc.queryForObject("SELECT status FROM stop_proposal WHERE id = ?", String.class, proposal);
    }

    private List<UUID> photoIds(UUID proposal) {
        return jdbc.query("SELECT unnest(photo_ids) FROM stop_proposal WHERE id = ?",
                (rs, i) -> rs.getObject(1, UUID.class), proposal);
    }

    /** Una propuesta PENDING en el lote del viaje (que se crea si falta), con {@code photos} fotos nuevas. */
    private UUID proposal(UUID trip, UUID owner, String name, String country, LocalDateTime at, int photos) {
        jdbc.update("""
                INSERT INTO stop_proposal_batch (id, trip_id, status) VALUES (?, ?, 'READY')
                ON CONFLICT (trip_id) DO NOTHING""", UUID.randomUUID(), trip);
        UUID batch = jdbc.queryForObject("SELECT id FROM stop_proposal_batch WHERE trip_id = ?", UUID.class, trip);
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < photos; i++) {
            ids.add(photo(trip, owner, at == null ? null : at.plusMinutes(i)).toString());
        }
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO stop_proposal (id, batch_id, position, lat, lng, name, country, first_taken_at,
                                           last_taken_at, photo_ids)
                VALUES (?, ?, 0, 64.1, -21.9, ?, ?, ?, ?, ?::uuid[])""", id, batch, name, country,
                at == null ? null : Timestamp.valueOf(at), at == null ? null : Timestamp.valueOf(at.plusMinutes(photos)),
                ids.toArray(String[]::new));
        return id;
    }

    private UUID photo(UUID trip, UUID owner, LocalDateTime at) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, taken_at, gps_lat, gps_lng)
                VALUES (?, ?, ?, 40, 30, 100, ?, 64.1, -21.9)""", id, trip, owner,
                at == null ? null : Timestamp.valueOf(at));
        return id;
    }

    private UUID createTrip(String token, String visibility) throws Exception {
        MvcTestResult result = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"" + visibility + "\"}")
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return UUID.fromString(JsonPath.parse(result.getResponse().getContentAsString()).read("$.id"));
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
