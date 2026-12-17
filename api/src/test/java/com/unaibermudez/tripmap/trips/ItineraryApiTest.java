package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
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
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code GET/PUT /trips/{id}/itinerary} de punta a punta: ids estables,
 * versiones, autorización, tramos y carreras entre dos escrituras.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class ItineraryApiTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private JsonMapper json;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private String owner;
    private String other;

    // Las cinco paradas del documento base, por orden.
    private final UUID s1 = UUID.randomUUID();
    private final UUID s2 = UUID.randomUUID();
    private final UUID s3 = UUID.randomUUID();
    private final UUID s4 = UUID.randomUUID();
    private final UUID s5 = UUID.randomUUID();

    @BeforeEach
    void createUsers() {
        owner = token(user());
        other = token(user());
    }

    @Test
    void aNewTripHasAnEmptyItineraryAtVersionZero() throws Exception {
        String id = createTrip(owner, "PRIVATE");

        MvcTestResult read = getItinerary(owner, id);
        assertThat(read).hasStatus(HttpStatus.OK);
        assertThat(read.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"0\"");
        assertThat(body(read).<List<?>>read("$.chapters")).isEmpty();
    }

    @Test
    void putSavesTheDocumentAndGetReturnsItUnchanged() throws Exception {
        String id = createTrip(owner, "PRIVATE");

        MvcTestResult saved = put(owner, id, "\"0\"", baseDocument());
        assertThat(saved).hasStatus(HttpStatus.OK);
        assertThat(saved.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"1\"");
        DocumentContext doc = body(saved);
        assertThat(doc.<List<String>>read("$.chapters[*].title")).containsExactly("Costa", "Sur", "Vuelta");
        assertThat(doc.<List<String>>read("$.chapters[*].id")).hasSize(3).doesNotContainNull();
        assertThat(doc.<List<String>>read("$.chapters[*].stops[*].id"))
                .containsExactly(s1.toString(), s2.toString(), s3.toString(), s4.toString(), s5.toString());
        assertThat(doc.<String>read("$.chapters[0].subtitle")).isEqualTo("De Reikiavik al sur");
        assertThat(doc.<Object>read("$.chapters[0].stops[0].arrivalMode")).isNull();
        assertThat(doc.<String>read("$.chapters[0].stops[1].arrivalMode")).isEqualTo("car");
        assertThat(doc.<List<Double>>read("$.chapters[0].stops[1].coords")).containsExactly(-19.99, 63.62);
        assertThat(doc.<List<List<Double>>>read("$.chapters[0].stops[1].arrivalVia"))
                .containsExactly(List.of(-21.2, 64.0));
        assertThat(doc.<Integer>read("$.chapters[0].stops[1].dayEnd")).isEqualTo(3);
        assertThat(doc.<String>read("$.chapters[0].stops[1].photos[0].focus")).isEqualTo("50% 62%");

        MvcTestResult read = getItinerary(owner, id);
        assertThat(read.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"1\"");
        assertThat(read.getResponse().getContentAsString()).isEqualTo(saved.getResponse().getContentAsString());
        // La versión del viaje es la misma que la del itinerario.
        assertThat(mvc.get().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .exchange().getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"1\"");
    }

    @Test
    void aSecondPutKeepsIdsWhileReorderingDeletingAddingAndMoving() throws Exception {
        String id = createTrip(owner, "PRIVATE");
        DocumentContext first = body(put(owner, id, "\"0\"", baseDocument()));
        String costa = first.read("$.chapters[0].id");
        String sur = first.read("$.chapters[1].id");
        String vuelta = first.read("$.chapters[2].id");
        UUID s6 = UUID.randomUUID();

        // Costa pierde s2, que pasa a Sur; s3 y s4 se cambian el orden y el
        // slug; s5 desaparece con su capítulo y llega uno nuevo con s6.
        Map<String, Object> document = document(
                chapter(costa, "Costa", stop(s1, "reikiavik", -21.94, 64.14, null)),
                chapter(sur, "Sur y este",
                        stop(s4, "vik", -16.23, 64.05, "bus"),
                        stop(s3, "jokulsarlon", -19.01, 63.42, "car"),
                        stop(s2, "seljalandsfoss", -19.99, 63.62, "car")),
                chapter(null, "Norte", stop(s6, "akureyri", -18.09, 65.68, "plane")));

        MvcTestResult saved = put(owner, id, "\"1\"", document);
        assertThat(saved).hasStatus(HttpStatus.OK);
        assertThat(saved.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"2\"");
        DocumentContext doc = body(saved);
        assertThat(doc.<String>read("$.chapters[0].id")).isEqualTo(costa);
        assertThat(doc.<String>read("$.chapters[1].id")).isEqualTo(sur);
        assertThat(doc.<String>read("$.chapters[1].title")).isEqualTo("Sur y este");
        assertThat(doc.<String>read("$.chapters[2].id")).isNotIn(costa, sur, vuelta);
        assertThat(doc.<List<String>>read("$.chapters[*].stops[*].id"))
                .containsExactly(s1.toString(), s4.toString(), s3.toString(), s2.toString(), s6.toString());
        assertThat(doc.<List<String>>read("$.chapters[1].stops[*].slug"))
                .containsExactly("vik", "jokulsarlon", "seljalandsfoss");

        assertThat(jdbc.queryForObject("SELECT chapter_id FROM stop WHERE id = ?", UUID.class, s2))
                .hasToString(sur);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE id = ?", Integer.class, s5)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM chapter WHERE id = ?::uuid", Integer.class, vuelta))
                .isZero();
        assertThat(jdbc.queryForList("SELECT position FROM stop WHERE trip_id = ?::uuid ORDER BY position",
                Integer.class, id)).containsExactly(0, 1, 2, 3, 4);
        assertThat(getItinerary(owner, id).getResponse().getContentAsString())
                .isEqualTo(saved.getResponse().getContentAsString());
    }

    @Test
    void anOldVersionGets412AndAMissingIfMatchGets428() throws Exception {
        String id = createTrip(owner, "PRIVATE");
        assertThat(put(owner, id, "\"0\"", baseDocument())).hasStatus(HttpStatus.OK);

        MvcTestResult stale = put(owner, id, "\"0\"", baseDocument());
        assertThat(stale).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(stale.getResponse().getContentType()).isEqualTo("application/problem+json");

        MvcTestResult missing = put(owner, id, null, baseDocument());
        assertThat(missing).hasStatus(HttpStatus.PRECONDITION_REQUIRED);
        assertThat(missing.getResponse().getContentType()).isEqualTo("application/problem+json");

        assertThat(getItinerary(owner, id).getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"1\"");
    }

    @Test
    void anInvalidDocumentGets422WithEveryPointerAndSavesNothing() throws Exception {
        String id = createTrip(owner, "PRIVATE");
        Map<String, Object> document = document(
                chapter(null, "Costa", stop(s1, "reikiavik", -21.94, 64.14, "car")),
                chapter(null, "Sur", stop(s2, "Vik", -19.01, 95.0, "car")));

        MvcTestResult result = put(owner, id, "\"0\"", document);
        assertThat(result).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        DocumentContext problem = body(result);
        assertThat(problem.<String>read("$.type")).isEqualTo("urn:tripmap:problem:invalid-itinerary");
        assertThat(problem.<List<String>>read("$.errors[*].pointer")).containsExactlyInAnyOrder(
                "/chapters/0/stops/0/arrivalMode", "/chapters/1/stops/0/slug", "/chapters/1/stops/0/coords/1");
        assertThat(getItinerary(owner, id).getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"0\"");
    }

    @Test
    void anotherUserGets404OnAPrivateTripAnd403OnAPublicOne() throws Exception {
        String hidden = createTrip(owner, "PRIVATE");
        assertThat(getItinerary(other, hidden)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(put(other, hidden, "\"0\"", baseDocument())).hasStatus(HttpStatus.NOT_FOUND);
        // El 404 va antes que el 428.
        assertThat(put(other, hidden, null, baseDocument())).hasStatus(HttpStatus.NOT_FOUND);

        String shown = createTrip(owner, "PUBLIC");
        assertThat(getItinerary(other, shown)).hasStatus(HttpStatus.OK);
        MvcTestResult forbidden = put(other, shown, "\"0\"", baseDocument());
        assertThat(forbidden).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(forbidden.getResponse().getContentType()).isEqualTo("application/problem+json");

        assertThat(mvc.get().uri("/api/v1/trips/" + shown + "/itinerary")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id IN (?::uuid, ?::uuid)",
                Integer.class, hidden, shown)).isZero();
    }

    @Test
    void idsFromAnotherTripAreRejectedWithPointers() throws Exception {
        String mine = createTrip(owner, "PRIVATE");
        DocumentContext saved = body(put(owner, mine, "\"0\"", baseDocument()));
        String myChapter = saved.read("$.chapters[0].id");

        String theirs = createTrip(other, "PRIVATE");
        Map<String, Object> stolen = document(
                chapter(myChapter, "Costa", stop(UUID.randomUUID(), "a", -21.94, 64.14, null)),
                chapter(null, "Sur", stop(s3, "b", -19.01, 63.42, "car")));

        MvcTestResult result = put(other, theirs, "\"0\"", stolen);
        assertThat(result).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        DocumentContext problem = body(result);
        assertThat(problem.<List<String>>read("$.errors[*].pointer"))
                .containsExactlyInAnyOrder("/chapters/0/id", "/chapters/1/stops/0/id");
        assertThat(problem.<List<String>>read("$.errors[*].code"))
                .containsExactlyInAnyOrder("chapter-not-found", "stop-id-taken");
        // La parada sigue en su viaje, intacta.
        assertThat(jdbc.queryForObject("SELECT trip_id FROM stop WHERE id = ?", UUID.class, s3)).hasToString(mine);
        assertThat(jdbc.queryForObject("SELECT slug FROM stop WHERE id = ?", String.class, s3)).isEqualTo("vik");
    }

    @Test
    void aChangedArrivalDropsItsSegmentAndAnIntactOneIsKept() throws Exception {
        String id = createTrip(owner, "PUBLIC");
        String slug = body(mvc.get().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + owner)
                .exchange()).read("$.slug");
        ItineraryDocument saved = json.readValue(
                put(owner, id, "\"0\"", baseDocument()).getResponse().getContentAsString(), ItineraryDocument.class);
        List<ItineraryDocument.StopDoc> stops = saved.chapters().stream()
                .flatMap(chapter -> chapter.stops().stream()).toList();
        for (int i = 1; i < stops.size(); i++) {
            insertSegment(stops.get(i - 1), stops.get(i));
        }
        assertThat(geometryStopIds(slug)).containsExactly(s2.toString(), s3.toString(), s4.toString(),
                s5.toString());
        jdbc.update("UPDATE route_segment SET distance_m = 132000, duration_s = 6600 WHERE stop_id = ?", s2);
        DocumentContext geometry = body(mvc.get().uri("/api/v1/public/trips/" + slug + "/geometry").exchange());
        assertThat(geometry.read("$.features[?(@.properties.stopId == '" + s2 + "')].properties.distanceM",
                List.class)).containsExactly(132000.0);
        assertThat(geometry.read("$.features[?(@.properties.stopId == '" + s2 + "')].properties.durationS",
                List.class)).containsExactly(6600);
        assertThat(geometry.read("$.features[?(@.properties.stopId == '" + s3 + "')].properties.distanceM",
                List.class)).containsExactly((Object) null);

        // s3 se mueve: cambian su tramo y el de s4, que sale de ella. s5 cambia de modo.
        // El de s2 queda igual aunque su capítulo cambie de título.
        Map<String, Object> document = document(
                chapter(saved.chapters().get(0).id().toString(), "Otra costa",
                        stop(s1, "reikiavik", -21.94, 64.14, null),
                        stop(s2, "seljalandsfoss", -19.99, 63.62, "car", List.of(List.of(-21.2, 64.0)))),
                chapter(saved.chapters().get(1).id().toString(), "Sur",
                        stop(s3, "vik", -19.0, 63.43, "car"),
                        stop(s4, "jokulsarlon", -16.23, 64.05, "bus")),
                chapter(saved.chapters().get(2).id().toString(), "Vuelta",
                        stop(s5, "keflavik", -22.54, 63.97, "car")));
        assertThat(put(owner, id, "\"1\"", document)).hasStatus(HttpStatus.OK);

        assertThat(jdbc.queryForList("""
                SELECT rs.stop_id FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?::uuid""", UUID.class, id)).containsExactly(s2);
        assertThat(geometryStopIds(slug)).containsExactly(s2.toString());
    }

    @Test
    void twoConcurrentPutsWithTheSameVersionGiveOne200AndOne412() throws Exception {
        String id = createTrip(owner, "PRIVATE");
        assertThat(put(owner, id, "\"0\"", baseDocument())).hasStatus(HttpStatus.OK);

        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (String title : List.of("Uno", "Dos")) {
                Map<String, Object> document = document(
                        chapter(null, title, stop(s1, "reikiavik", -21.94, 64.14, null)),
                        chapter(null, title, stop(s2, "vik", -19.01, 63.42, "car")));
                Callable<Integer> call = () -> {
                    start.await();
                    return put(owner, id, "\"1\"", document).getResponse().getStatus();
                };
                results.add(pool.submit(call));
            }
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : results) {
                statuses.add(result.get(30, TimeUnit.SECONDS));
            }
            assertThat(statuses).containsExactlyInAnyOrder(200, 412);
        } finally {
            pool.shutdownNow();
        }
        assertThat(getItinerary(owner, id).getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"2\"");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?::uuid", Integer.class, id))
                .isEqualTo(2);
    }

    /**
     * La carrera de verdad: el PUT lee la versión 1, pasa el If-Match y se
     * queda esperando el bloqueo de la fila del viaje, que otra transacción
     * ya ha subido a 2. Al confirmarse esa, el PUT tiene que dar 412.
     */
    @Test
    void aPutThatLosesTheRowLockRaceGets412AndWritesNothing() throws Exception {
        String id = createTrip(owner, "PRIVATE");
        assertThat(put(owner, id, "\"0\"", baseDocument())).hasStatus(HttpStatus.OK);

        ExecutorService pool = Executors.newSingleThreadExecutor();
        try (Connection rival = dataSource.getConnection()) {
            rival.setAutoCommit(false);
            try (PreparedStatement bump = rival.prepareStatement(
                    "UPDATE trip SET version = version + 1 WHERE id = ?::uuid")) {
                bump.setString(1, id);
                bump.executeUpdate();
            }
            Map<String, Object> document = document(
                    chapter(null, "Perdedor", stop(UUID.randomUUID(), "x", -21.94, 64.14, null)));
            Future<MvcTestResult> loser = pool.submit(() -> put(owner, id, "\"1\"", document));

            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
            while (!waitingForLock(id) && System.nanoTime() < deadline) {
                Thread.onSpinWait();
            }
            assertThat(waitingForLock(id)).isTrue();
            rival.commit();

            MvcTestResult result = loser.get(30, TimeUnit.SECONDS);
            assertThat(result).hasStatus(HttpStatus.PRECONDITION_FAILED);
            assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        } finally {
            pool.shutdownNow();
        }
        assertThat(jdbc.queryForList("SELECT id FROM stop WHERE trip_id = ?::uuid", UUID.class, id))
                .containsExactlyInAnyOrder(s1, s2, s3, s4, s5);
    }

    @Test
    void aBodyOverTheLimitGets413() throws Exception {
        String id = createTrip(owner, "PRIVATE");
        byte[] huge = new byte[ItineraryBodyLimitFilter.MAX_BYTES + 1];
        java.util.Arrays.fill(huge, (byte) ' ');

        MvcTestResult result = mvc.put().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).header(HttpHeaders.IF_MATCH, "\"0\"")
                .contentType(MediaType.APPLICATION_JSON).content(huge).exchange();
        assertThat(result).hasStatus(HttpStatus.CONTENT_TOO_LARGE);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(body(result).<Integer>read("$.status")).isEqualTo(413);
    }

    /** Si el PUT está bloqueado esperando la fila del viaje. */
    private boolean waitingForLock(String tripId) {
        Integer waiting = jdbc.queryForObject("""
                SELECT count(*) FROM pg_stat_activity
                WHERE wait_event_type = 'Lock' AND query ILIKE 'update trip%'""", Integer.class);
        return waiting != null && waiting > 0;
    }

    private void insertSegment(ItineraryDocument.StopDoc from, ItineraryDocument.StopDoc to) {
        jdbc.update("""
                INSERT INTO route_segment (stop_id, geometry, source, input_hash)
                VALUES (?, ST_GeogFromText(?), 'OSRM', ?)""",
                to.id(), "LINESTRING(" + from.coords().get(0) + " " + from.coords().get(1) + ", "
                        + to.coords().get(0) + " " + to.coords().get(1) + ")",
                RouteSegment.inputHash(from, to));
    }

    private List<String> geometryStopIds(String slug) throws Exception {
        return body(mvc.get().uri("/api/v1/public/trips/" + slug + "/geometry").exchange())
                .read("$.features[*].properties.stopId");
    }

    /** Tres capítulos y cinco paradas, con todo lo que admite una parada. */
    private Map<String, Object> baseDocument() {
        Map<String, Object> seljalandsfoss = stop(s2, "seljalandsfoss", -19.99, 63.62, "car",
                List.of(List.of(-21.2, 64.0)));
        seljalandsfoss.put("dayStart", 2);
        seljalandsfoss.put("dayEnd", 3);
        seljalandsfoss.put("photos", List.of(Map.of("src", "/photos/seljalandsfoss-1.jpg", "caption",
                "Detrás de la cascada", "date", "2026-04-30", "width", 900, "height", 1600, "focus", "50% 62%")));
        Map<String, Object> costa = chapter(null, "Costa", stop(s1, "reikiavik", -21.94, 64.14, null),
                seljalandsfoss);
        costa.put("subtitle", "De Reikiavik al sur");
        return document(costa,
                chapter(null, "Sur", stop(s3, "vik", -19.01, 63.42, "car"),
                        stop(s4, "jokulsarlon", -16.23, 64.05, "bus")),
                chapter(null, "Vuelta", stop(s5, "keflavik", -22.54, 63.97, "plane")));
    }

    @SafeVarargs
    private static Map<String, Object> document(Map<String, Object>... chapters) {
        return Map.of("chapters", List.of(chapters));
    }

    @SafeVarargs
    private static Map<String, Object> chapter(String id, String title, Map<String, Object>... stops) {
        Map<String, Object> chapter = new LinkedHashMap<>();
        chapter.put("id", id);
        chapter.put("title", title);
        chapter.put("color", "#c2410c");
        chapter.put("stops", List.of(stops));
        return chapter;
    }

    private static Map<String, Object> stop(UUID id, String slug, double lng, double lat, String arrivalMode) {
        return stop(id, slug, lng, lat, arrivalMode, List.of());
    }

    private static Map<String, Object> stop(UUID id, String slug, double lng, double lat, String arrivalMode,
            List<List<Double>> arrivalVia) {
        Map<String, Object> stop = new LinkedHashMap<>();
        stop.put("id", id.toString());
        stop.put("slug", slug);
        stop.put("name", slug);
        stop.put("title", "Parada " + slug);
        stop.put("country", "IS");
        stop.put("coords", List.of(lng, lat));
        stop.put("dayStart", 1);
        stop.put("body", "");
        stop.put("arrivalMode", arrivalMode);
        stop.put("arrivalVia", arrivalVia);
        stop.put("photos", List.of());
        return stop;
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, "u-" + id + "@example.com");
        return id;
    }

    private String token(UUID userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .subject(userId.toString())
                .issuedAt(now)
                .expiresAt(now.plusSeconds(600))
                .claim("roles", List.of("USER"))
                .build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }

    private String createTrip(String token, String visibility) throws Exception {
        MvcTestResult result = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"" + visibility + "\"}")
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return body(result).read("$.id");
    }

    private MvcTestResult getItinerary(String token, String id) {
        return mvc.get().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult put(String token, String id, String ifMatch, Map<String, Object> document) {
        var request = mvc.put().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(document));
        if (ifMatch != null) {
            request = request.header(HttpHeaders.IF_MATCH, ifMatch);
        }
        return request.exchange();
    }

    private static DocumentContext body(MvcTestResult result) throws Exception {
        return JsonPath.parse(result.getResponse().getContentAsString());
    }
}
