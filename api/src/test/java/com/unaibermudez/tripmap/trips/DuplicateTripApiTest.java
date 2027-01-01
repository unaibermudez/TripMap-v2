package com.unaibermudez.tripmap.trips;

import static java.util.Map.entry;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Copiar un itinerario o un viaje hecho: qué se copia, qué cambia y quién puede. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class DuplicateTripApiTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private TripRepository trips;

    @Autowired
    private RouteSegmentRepository routeSegments;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    /** Lo que se espera de una columna de la copia; cualquier otro texto es su valor exacto. */
    private static final String SAME = "=";
    private static final String NEW = "nuevo";
    private static final String NOTHING = "nulo";

    @Autowired
    private PhotoReferences photoReferences;

    @Autowired
    private PlatformTransactionManager transactionManager;

    private UUID userId;
    private String user;
    private String other;

    @BeforeEach
    void createUsers() {
        userId = user("USER");
        user = token(userId, "USER");
        other = token(user("USER"), "USER");
    }

    @Test
    void theCopyIsAPrivateTripOfTheUserWithDatesAndItsOwnIds() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        UUID firstStop = template.getChapters().get(0).getStops().get(0).getId();

        MvcTestResult result = duplicate(user, template.getId(), "Mi Ring Road", "2027-06-12");
        assertThat(result).hasStatus(HttpStatus.CREATED);
        DocumentContext body = json(result);
        String id = body.read("$.id");
        assertThat(result.getResponse().getHeader(HttpHeaders.LOCATION)).isEqualTo("/api/v1/trips/" + id);
        assertThat(result.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo("\"0\"");
        assertThat(body.<Boolean>read("$.idea")).isFalse();
        assertThat(body.<String>read("$.visibility")).isEqualTo("PRIVATE");
        assertThat(body.<String>read("$.startDate")).isEqualTo("2027-06-12");
        assertThat(body.<String>read("$.title")).isEqualTo("Mi Ring Road");
        assertThat(body.<String>read("$.slug")).startsWith("mi-ring-road");
        assertThat(body.<Boolean>read("$.featured")).isFalse();
        assertThat(body.<Boolean>read("$.canEdit")).isTrue();

        // Es suyo y apunta a su plantilla.
        assertThat(jdbc.queryForObject("SELECT owner_id::text FROM trip WHERE id = ?::uuid", String.class, id))
                .isEqualTo(userId.toString());
        assertThat(jdbc.queryForObject("SELECT source_trip_id::text FROM trip WHERE id = ?::uuid", String.class, id))
                .isEqualTo(template.getId().toString());

        // El itinerario es el mismo, con otros ids; la plantilla sigue como estaba.
        MvcTestResult itinerary = mvc.get().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).exchange();
        assertThat(itinerary).hasStatus(HttpStatus.OK);
        DocumentContext copy = json(itinerary);
        assertThat(copy.<List<String>>read("$.chapters[*].title")).containsExactly("Sur", "Norte");
        assertThat(copy.<List<String>>read("$.chapters[*].stops[*].slug")).containsExactly("a", "b", "c");
        assertThat(copy.<List<Integer>>read("$.chapters[*].stops[*].dayStart")).containsExactly(1, 2, 3);
        assertThat(copy.<String>read("$.chapters[0].stops[1].body")).isEqualTo("Texto de b");
        assertThat(copy.<List<String>>read("$.chapters[*].stops[*].id")).doesNotContain(firstStop.toString());
        assertThat(copy.<List<String>>read("$.chapters[*].stops[*].id")).doesNotHaveDuplicates();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?::uuid", Long.class,
                template.getId())).isEqualTo(3);
    }

    @Test
    void theComputedSegmentsAreCopiedWithTheirHash() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        String id = json(duplicate(user, template.getId(), "Con tramos", "2027-06-12")).read("$.id");

        List<String> copied = jdbc.queryForList("""
                SELECT rs.input_hash FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?::uuid ORDER BY s.position""", String.class, id);
        List<String> original = jdbc.queryForList("""
                SELECT rs.input_hash FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?::uuid ORDER BY s.position""", String.class, template.getId());
        assertThat(original).hasSize(2);
        assertThat(copied).isEqualTo(original);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?::uuid AND rs.distance_m = 1234""", Long.class, id)).isEqualTo(2);
    }

    @Test
    void aSecondCopyWithTheSameTitleGetsAnotherSlug() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        String first = json(duplicate(user, template.getId(), "Mismo título", "2027-06-12")).read("$.slug");
        String second = json(duplicate(user, template.getId(), "Mismo título", "2027-07-01")).read("$.slug");
        assertThat(second).isNotEqualTo(first);
    }

    /** Una columna nueva hace fallar el test hasta que se decide aquí si se copia. */
    @Test
    void aCopyOfAJourneyTakesTheRouteAndNothingTheAuthorWrote() throws Exception {
        UUID source = fullTrip(Trip.Kind.JOURNEY, AUTHOR_ID);
        UUID copy = copyOf(user, source);
        // De la papelera no se copia, ni de uno retirado que no es tuyo: el origen solo tiene las fechas después.
        jdbc.update("UPDATE trip SET deleted_at = now(), withdrawn_at = now() WHERE id = ?", source);

        assertColumns("trip", source, copy, Map.ofEntries(
                entry("id", NEW), entry("owner_id", userId.toString()), entry("slug", NEW),
                entry("title", "Mi copia"), entry("description", NOTHING), entry("kind", "JOURNEY"),
                entry("start_date", "2027-06-12"), entry("visibility", "PRIVATE"), entry("featured", "false"),
                entry("cover_photo_id", NOTHING), entry("source_trip_id", source.toString()),
                entry("version", "0"), entry("created_at", NEW), entry("updated_at", NEW),
                entry("deleted_at", NOTHING), entry("withdrawn_at", NOTHING),
                entry("last_written_by_assistant", "false")));
        assertColumns("chapter", source, copy, Map.of("id", NEW, "trip_id", copy.toString(), "position", SAME,
                "title", SAME, "subtitle", NOTHING, "color", SAME));
        assertColumns("stop", source, copy, Map.ofEntries(
                entry("id", NEW), entry("trip_id", copy.toString()), entry("chapter_id", NEW),
                entry("position", SAME), entry("slug", NEW), entry("name", SAME), entry("title", NEW),
                entry("country", SAME), entry("point", SAME), entry("day_start", SAME), entry("day_end", SAME),
                entry("body", ""), entry("arrival_mode", SAME), entry("arrival_via", SAME), entry("photos", "[]")));
        assertColumns("route_segment", source, copy, Map.of("stop_id", NEW, "geometry", SAME, "distance_m", SAME,
                "duration_s", SAME, "source", SAME, "input_hash", SAME, "computed_at", NEW));

        // El título y el slug son obligatorios: salen del nombre, sin repetirse.
        assertThat(jdbc.queryForList("SELECT title FROM stop WHERE trip_id = ? ORDER BY position", String.class, copy))
                .containsExactly("Playa Negra", "Playa Negra");
        assertThat(jdbc.queryForList("SELECT slug FROM stop WHERE trip_id = ? ORDER BY position", String.class, copy))
                .containsExactly("playa-negra", "playa-negra-2");
        assertThat(snapshot(copy)).doesNotContainIgnoringCase("secreto").doesNotContain("/media/", "2026-04-28");
        // Y lo que se copia vale como itinerario: se puede volver a guardar tal cual (la primera parada, sin la
        // llegada que solo lleva aquí para que no haya columnas vacías).
        jdbc.update("UPDATE stop SET arrival_mode = NULL, arrival_via = NULL WHERE trip_id = ? AND position = 0", copy);
        MvcTestResult itinerary = mvc.get().uri("/api/v1/trips/" + copy + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).exchange();
        assertThat(mvc.put().uri("/api/v1/trips/" + copy + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).header(HttpHeaders.IF_MATCH, "\"0\"")
                .contentType(MediaType.APPLICATION_JSON).content(itinerary.getResponse().getContentAsString()))
                .hasStatus(HttpStatus.OK);
    }

    @Test
    void aCopyOfAnIdeaKeepsItsTexts() throws Exception {
        UUID source = fullTrip(Trip.Kind.TEMPLATE, AUTHOR_ID);
        UUID copy = copyOf(user, source);

        assertThat(jdbc.queryForObject("SELECT description FROM trip WHERE id = ?", String.class, copy))
                .isEqualTo("Secreto de la descripción");
        assertColumns("chapter", source, copy, Map.of("id", NEW, "trip_id", copy.toString(), "position", SAME,
                "title", SAME, "subtitle", SAME, "color", SAME));
        assertColumns("stop", source, copy, Map.ofEntries(
                entry("id", NEW), entry("trip_id", copy.toString()), entry("chapter_id", NEW),
                entry("position", SAME), entry("slug", SAME), entry("name", SAME), entry("title", SAME),
                entry("country", SAME), entry("point", SAME), entry("day_start", SAME), entry("day_end", SAME),
                entry("body", SAME), entry("arrival_mode", SAME), entry("arrival_via", SAME), entry("photos", SAME)));
    }

    /** Privacidad: una plantilla antigua de una persona es un viaje suyo, con su relato y sus fotos. */
    @Test
    void aTemplateOfAPersonNeverPassesItsTextsOrPhotos() throws Exception {
        for (UUID owner : List.of(userId, user("USER"))) {
            UUID source = fullTrip(Trip.Kind.TEMPLATE, owner);

            UUID copy = copyOf(user, source);

            assertThat(snapshot(copy)).doesNotContainIgnoringCase("secreto").doesNotContain("/media/");
            assertThat(jdbc.queryForObject("SELECT kind FROM trip WHERE id = ?", String.class, copy))
                    .isEqualTo("JOURNEY");
        }
    }

    @Test
    void copyingYourOwnJourneyFollowsTheSameRule() throws Exception {
        UUID source = fullTrip(Trip.Kind.JOURNEY, userId);
        jdbc.update("UPDATE trip SET visibility = 'PRIVATE' WHERE id = ?", source);

        assertThat(snapshot(copyOf(user, source))).doesNotContainIgnoringCase("secreto").doesNotContain("/media/");
    }

    /** Ni la copia de la copia: duplicarlo no es un atajo para publicarlo. */
    @Test
    void aCopyOfYourOwnWithdrawnTripIsWithdrawnToo() throws Exception {
        UUID source = fullTrip(Trip.Kind.JOURNEY, userId);
        jdbc.update("UPDATE trip SET visibility = 'PRIVATE', withdrawn_at = now() WHERE id = ?", source);

        UUID copy = copyOf(user, copyOf(user, source));

        assertThat(mvc.patch().uri("/api/v1/trips/" + copy).header(HttpHeaders.AUTHORIZATION, "Bearer " + user)
                .header(HttpHeaders.IF_MATCH, "\"0\"").contentType(MediaType.APPLICATION_JSON)
                .content("{\"visibility\":\"LINK\"}")).hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson().extractingPath("$.type").isEqualTo("urn:tripmap:problem:trip-withdrawn");
    }

    /** La marca es del dueño: a un administrador que lo copia para mirarlo no le impide nada. */
    @Test
    void anAdminsCopyOfSomeoneElsesWithdrawnTripIsNotWithdrawn() throws Exception {
        UUID source = fullTrip(Trip.Kind.JOURNEY, userId);
        jdbc.update("UPDATE trip SET visibility = 'PRIVATE', withdrawn_at = now() WHERE id = ?", source);

        UUID copy = copyOf(token(user("ADMIN"), "ADMIN"), source);

        assertThat(rows("trip", copy).getFirst().get("withdrawn_at")).isNull();
    }

    @Test
    void whatHangsFromTheOriginalIsNotCopiedAndTheTwoTripsAreIndependent() throws Exception {
        UUID source = fullTrip(Trip.Kind.JOURNEY, AUTHOR_ID);
        jdbc.update("INSERT INTO share_link (id, trip_id, token_hash) VALUES (?, ?, ?)", UUID.randomUUID(), source,
                UUID.randomUUID().toString());
        jdbc.update("INSERT INTO stop_proposal_batch (id, trip_id, status) VALUES (?, ?, 'READY')", UUID.randomUUID(),
                source);
        UUID highlighter = user("USER");
        jdbc.update("INSERT INTO profile_highlight (user_id, position, trip_id) VALUES (?, 0, ?)", highlighter, source);
        String before = snapshot(source);

        UUID copy = copyOf(user, source);
        for (String table : List.of("share_link", "stop_proposal_batch", "profile_highlight", "photo")) {
            assertThat(jdbc.queryForObject("SELECT count(*) FROM " + table + " WHERE trip_id = ?", Integer.class, copy))
                    .as(table).isZero();
        }
        assertThat(snapshot(source)).isEqualTo(before);

        // Borrar la copia no suelta las fotos del original.
        UUID second = copyOf(user, source);
        assertThat(mvc.delete().uri("/api/v1/trips/" + copy).header(HttpHeaders.AUTHORIZATION, "Bearer " + user))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(snapshot(source)).isEqualTo(before);
        assertThat(photoReferences.referencedAmong(List.of(photoOf(source)))).containsExactly(photoOf(source));

        // Ni borrar el original cambia la copia, que tampoco retiene sus fotos.
        UUID photo = photoOf(source);
        String kept = snapshot(second);
        jdbc.update("DELETE FROM trip WHERE id = ?", source);
        assertThat(snapshot(second)).isEqualTo(kept);
        assertThat(photoReferences.referencedAmong(List.of(photo))).isEmpty();
    }

    /**
     * La copia se queda parada entre leer las paradas y leer los tramos: su alta espera a otro viaje sin confirmar con
     * el mismo slug. Ahí el autor guarda una parada nueva, a la que le llega su tramo.
     */
    @Test
    void aCopyIsWholeEvenIfTheAuthorSavesInTheMiddle() throws Exception {
        UUID source = fullTrip(Trip.Kind.JOURNEY, userId);
        jdbc.update("UPDATE stop SET arrival_mode = NULL, arrival_via = NULL WHERE trip_id = ? AND position = 0", source);
        UUID added = UUID.randomUUID();
        DocumentContext document = json(mvc.get().uri("/api/v1/trips/" + source + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).exchange());
        Map<String, Object> stop = new LinkedHashMap<>(document.<Map<String, Object>>read("$.chapters[0].stops[1]"));
        stop.put("id", added.toString());
        stop.put("slug", "nueva");
        document.add("$.chapters[0].stops", stop);
        String title = "A la vez " + UUID.randomUUID();

        CompletableFuture<?>[] running = new TransactionTemplate(transactionManager).execute(status -> {
            jdbc.update("""
                    INSERT INTO trip (id, owner_id, slug, title, kind, visibility)
                    VALUES (?, ?, ?, 'Otro', 'JOURNEY', 'PRIVATE')""", UUID.randomUUID(), userId,
                    TripService.slugify(title));
            CompletableFuture<MvcTestResult> copying = CompletableFuture.supplyAsync(
                    () -> duplicate(other, source, title, "2027-06-12"));
            LockWaits.untilDoneOrWaiting(jdbc, copying, 1);
            CompletableFuture<MvcTestResult> saving = CompletableFuture.supplyAsync(() -> {
                MvcTestResult saved = mvc.put().uri("/api/v1/trips/" + source + "/itinerary")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).header(HttpHeaders.IF_MATCH, "\"7\"")
                        .contentType(MediaType.APPLICATION_JSON).content(document.jsonString()).exchange();
                jdbc.update("""
                        INSERT INTO route_segment (stop_id, geometry, source, input_hash)
                        VALUES (?, 'LINESTRING(-20 64, -19 63)', 'OSRM', 'nuevo')""", added);
                return saved;
            });
            LockWaits.untilDoneOrWaiting(jdbc, saving, 2);
            status.setRollbackOnly();
            return new CompletableFuture<?>[] {copying, saving};
        });

        MvcTestResult copied = (MvcTestResult) running[0].join();
        assertThat(copied).hasStatus(HttpStatus.CREATED);
        assertThat((MvcTestResult) running[1].join()).hasStatus(HttpStatus.OK);
        // La copia es el viaje de antes de guardar, con sus dos paradas; el original tiene ya las tres.
        assertThat(rows("stop", UUID.fromString(json(copied).read("$.id")))).hasSize(2);
        assertThat(rows("stop", source)).hasSize(3);
    }

    @Test
    void aTripUnpublishedWhileTheCopyWaitsIsA404() {
        UUID source = fullTrip(Trip.Kind.JOURNEY, AUTHOR_ID);
        CompletableFuture<MvcTestResult> copy = new TransactionTemplate(transactionManager).execute(status -> {
            jdbc.update("UPDATE trip SET visibility = 'PRIVATE' WHERE id = ?", source);
            CompletableFuture<MvcTestResult> copying = CompletableFuture.supplyAsync(
                    () -> duplicate(user, source, "Mi copia", "2027-06-12"));
            LockWaits.untilDoneOrWaiting(jdbc, copying, 1);
            return copying;
        });
        assertThat(copy.join()).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void copyingYourOwnTripWhileTheAccountIsDeletedDoesNotDeadlock() {
        UUID source = fullTrip(Trip.Kind.JOURNEY, userId);
        CompletableFuture<MvcTestResult> copy = new TransactionTemplate(transactionManager).execute(status -> {
            jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", userId);
            CompletableFuture<MvcTestResult> copying = CompletableFuture.supplyAsync(
                    () -> duplicate(user, source, "Mi copia", "2027-06-12"));
            LockWaits.untilDoneOrWaiting(jdbc, copying, 1);
            jdbc.update("DELETE FROM app_user WHERE id = ?", userId);
            return copying;
        });
        assertThat(copy.join()).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void aJourneyYouCannotReadIsA404() throws Exception {
        for (Trip.Visibility visibility : List.of(Trip.Visibility.PRIVATE, Trip.Visibility.LINK)) {
            Trip journey = trip(Trip.Kind.JOURNEY, visibility);
            assertThat(duplicate(user, journey.getId(), "Copia", "2027-06-12")).hasStatus(HttpStatus.NOT_FOUND);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE owner_id = ?", Integer.class, userId)).isZero();
    }

    @Test
    void aTemplateYouCannotReadIsA404AndAnAnonymousCallerA401() throws Exception {
        Trip hidden = template(Trip.Visibility.PRIVATE);
        assertThat(duplicate(user, hidden.getId(), "Copia", "2027-06-12")).hasStatus(HttpStatus.NOT_FOUND);
        Trip link = template(Trip.Visibility.LINK);
        assertThat(duplicate(user, link.getId(), "Copia", "2027-06-12")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.post().uri("/api/v1/trips/" + hidden.getId() + "/duplicate")
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"x\",\"startDate\":\"2027-06-12\"}")
                .exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void theRequestIsValidated() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        assertThat(duplicate(user, template.getId(), "   ", "2027-06-12")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(duplicate(user, template.getId(), "x".repeat(201), "2027-06-12")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(mvc.post().uri("/api/v1/trips/" + template.getId() + "/duplicate")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + user).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Sin fecha\"}").exchange()).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(duplicate(user, template.getId(), "Fecha mala", "no-es-una-fecha")).hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void aCopyCountsForTheTripQuota() throws Exception {
        Trip template = template(Trip.Visibility.PUBLIC);
        // El tope por defecto es 20: las altas llenan la cuota y la copia número 21 da 409.
        for (int i = 0; i < 20; i++) {
            assertThat(duplicate(user, template.getId(), "Copia " + i, "2027-06-12")).hasStatus(HttpStatus.CREATED);
        }
        MvcTestResult over = duplicate(user, template.getId(), "Una más", "2027-06-12");
        assertThat(over).hasStatus(HttpStatus.CONFLICT);
        assertThat(json(over).<String>read("$.type")).isEqualTo("urn:tripmap:problem:quota-exceeded");
        // Y no deja un viaje a medias.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE owner_id = ?::uuid", Long.class, userId))
                .isEqualTo(20);
        // Otra cuenta tiene su propia cuota.
        assertThat(duplicate(other, template.getId(), "De otra", "2027-06-12")).hasStatus(HttpStatus.CREATED);
    }

    /** Un viaje público con todas las columnas rellenas; lo que no debe salir de él lleva «secreto». */
    private UUID fullTrip(Trip.Kind kind, UUID ownerId) {
        Trip trip = new Trip(ownerId, "secreto-" + UUID.randomUUID(), "Secreto del título", kind,
                Trip.Visibility.PUBLIC);
        trip.setDescription("Secreto de la descripción");
        trip.setFeatured(true);
        Chapter chapter = trip.addChapter(0, "Costa Sur", "#c2410c");
        chapter.setSubtitle("Secreto del subtítulo");
        for (int i = 0; i < 2; i++) {
            Stop stop = chapter.addStop(UUID.randomUUID(), i, "secreto-" + i, "Playa Negra", "Secreto de la parada",
                    "IS", point(-19.0 + i, 63.4), 1 + i);
            stop.setDayEnd(2 + i);
            stop.setBody("Secreto del relato");
            stop.setArrival(Stop.TravelMode.CAR, WGS84.createMultiPoint(
                    new org.locationtech.jts.geom.Point[] {point(-19.5 + i, 63.5)}));
            stop.setPhotos(List.of(new ItineraryDocument.PhotoDoc("/media/" + UUID.randomUUID() + "/large",
                    "Secreto de la foto", "2026-04-28", 1600, 900, "50% 62%")));
        }
        trips.saveAndFlush(trip);
        for (Stop stop : chapter.getStops()) {
            RouteSegment segment = new RouteSegment(stop.getId(),
                    WGS84.createLineString(new Coordinate[] {new Coordinate(-20, 64), new Coordinate(-19, 63)}),
                    RouteSegment.Source.OSRM, "hash-" + stop.getPosition(), Instant.parse("2026-05-01T00:00:00Z"));
            segment.setMetrics(1234.0, 600);
            routeSegments.saveAndFlush(segment);
        }
        jdbc.update("UPDATE trip SET cover_photo_id = ?, source_trip_id = ?, version = 7, start_date = ? WHERE id = ?",
                photoOf(trip.getId()), UUID.randomUUID(),
                kind == Trip.Kind.JOURNEY ? LocalDate.parse("2026-04-28") : null, trip.getId());
        return trip.getId();
    }

    private UUID copyOf(String token, UUID source) throws Exception {
        MvcTestResult result = duplicate(token, source, "Mi copia", "2027-06-12");
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return UUID.fromString(json(result).read("$.id"));
    }

    private UUID photoOf(UUID trip) {
        return jdbc.queryForObject("""
                SELECT split_part(photos->0->>'src', '/', 3)::uuid FROM stop WHERE trip_id = ? AND position = 0""",
                UUID.class, trip);
    }

    /** Compara cada columna con lo esperado, fila a fila; exige que estén todas y que el origen las tenga rellenas. */
    private void assertColumns(String table, UUID source, UUID copy, Map<String, String> expected) {
        List<Map<String, String>> from = rows(table, source);
        List<Map<String, String>> to = rows(table, copy);
        assertThat(to).as(table).hasSameSizeAs(from).isNotEmpty();
        for (int i = 0; i < from.size(); i++) {
            Map<String, String> original = from.get(i);
            Map<String, String> copied = to.get(i);
            assertThat(original.keySet()).as(table).containsExactlyInAnyOrderElementsOf(expected.keySet());
            expected.forEach((column, value) -> {
                String at = table + "." + column;
                assertThat(original.get(column)).as(at + " del origen").isNotNull();
                switch (value) {
                    case SAME -> assertThat(copied.get(column)).as(at).isEqualTo(original.get(column));
                    case NEW -> assertThat(copied.get(column)).as(at).isNotNull().isNotEqualTo(original.get(column));
                    case NOTHING -> assertThat(copied.get(column)).as(at).isNull();
                    default -> assertThat(copied.get(column)).as(at).isEqualTo(value);
                }
            });
        }
    }

    /** Las filas de una tabla que son del viaje, con cada columna como texto. */
    private List<Map<String, String>> rows(String table, UUID trip) {
        String where = switch (table) {
            case "trip" -> "t.id = ?";
            case "route_segment" -> "t.stop_id IN (SELECT id FROM stop WHERE trip_id = ?)";
            default -> "t.trip_id = ?";
        };
        String order = switch (table) {
            case "trip" -> "t.id";
            case "route_segment" -> "t.input_hash";
            default -> "t.position";
        };
        return jdbc.query("SELECT t.* FROM " + table + " t WHERE " + where + " ORDER BY " + order, (rs, n) -> {
            Map<String, String> row = new LinkedHashMap<>();
            for (int i = 1; i <= rs.getMetaData().getColumnCount(); i++) {
                String value = rs.getString(i);
                row.put(rs.getMetaData().getColumnName(i),
                        "bool".equals(rs.getMetaData().getColumnTypeName(i)) ? String.valueOf(rs.getBoolean(i)) : value);
            }
            return row;
        }, trip);
    }

    /** Todo lo guardado del viaje en sus cuatro tablas. */
    private String snapshot(UUID trip) {
        return Stream.of("trip", "chapter", "stop", "route_segment")
                .map(table -> table + rows(table, trip)).collect(Collectors.joining("\n"));
    }

    /** Una plantilla de dos capítulos y tres paradas, con dos tramos calculados. */
    private Trip template(Trip.Visibility visibility) {
        Trip trip = trip(Trip.Kind.TEMPLATE, visibility);
        Chapter south = trip.addChapter(0, "Sur", "#c2410c");
        south.setSubtitle("Costa");
        Stop a = south.addStop(UUID.randomUUID(), 0, "a", "A", "Parada A", "IS", point(-21.9, 64.1), 1);
        Stop b = south.addStop(UUID.randomUUID(), 1, "b", "B", "Parada B", "IS", point(-19.0, 63.4), 2);
        b.setBody("Texto de b");
        b.setArrival(Stop.TravelMode.CAR, null);
        Chapter north = trip.addChapter(1, "Norte", "#0f766e");
        Stop c = north.addStop(UUID.randomUUID(), 2, "c", "C", "Parada C", "IS", point(-18.1, 65.7), 3);
        c.setDayEnd(3);
        c.setArrival(Stop.TravelMode.CAR, null);
        trips.saveAndFlush(trip);
        for (Stop stop : List.of(b, c)) {
            RouteSegment segment = new RouteSegment(stop.getId(),
                    WGS84.createLineString(new Coordinate[] {new Coordinate(-20, 64), new Coordinate(-19, 63)}),
                    RouteSegment.Source.OSRM, "hash-" + stop.getSlug(), Instant.now());
            segment.setMetrics(1234.0, 600);
            routeSegments.saveAndFlush(segment);
        }
        return trip;
    }

    private Trip trip(Trip.Kind kind, Trip.Visibility visibility) {
        String slug = "origen-" + UUID.randomUUID();
        Trip trip = new Trip(AUTHOR_ID, slug, "Origen", kind, visibility);
        trip.setDescription("Descripción de origen");
        if (kind == Trip.Kind.JOURNEY) {
            trips.saveAndFlush(trip);
        }
        return trip;
    }

    private static org.locationtech.jts.geom.Point point(double lng, double lat) {
        return WGS84.createPoint(new Coordinate(lng, lat));
    }

    private MvcTestResult duplicate(String token, UUID id, String title, String startDate) {
        return mvc.post().uri("/api/v1/trips/" + id + "/duplicate").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"startDate\":\"" + startDate + "\"}").exchange();
    }

    private static DocumentContext json(MvcTestResult result) throws Exception {
        return JsonPath.parse(result.getResponse().getContentAsString());
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, "u-" + id + "@example.com", role);
        return id;
    }

    private String token(UUID id, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
