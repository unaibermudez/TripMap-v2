package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.trips.PublicFixtures.Account;
import com.unaibermudez.tripmap.trips.PublicFixtures.At;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** La papelera: qué deja de existir, quién la ve y qué pasa cuando varias cosas borran a la vez. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class TripTrashTest {

    private static final String TRASH = "/api/v1/trips/trash";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private TripRepository trips;

    @Autowired
    private TripTrash trash;

    @Autowired
    private TripBackups backups;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Autowired
    private PlatformTransactionManager transactionManager;

    private PublicFixtures fixtures;
    private Account owner;
    private Account other;
    private String admin;

    @BeforeEach
    void setUp() {
        fixtures = new PublicFixtures(mvc, jdbc, encoder, issuer, trips);
        owner = fixtures.account();
        other = fixtures.account();
        admin = admin(fixtures.account().id());
    }

    @Test
    void aDeletedTripIsListedAndComesBackPrivateWithItsItinerary() throws Exception {
        UUID photo = UUID.randomUUID();
        Trip trip = trips.findById(fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, null,
                new At("IS", -20, 64, 1, 2, List.of("/media/" + photo + "/large")), At.of("IS", 4)).getId())
                .orElseThrow();
        UUID id = trip.getId();
        String before = itinerary(id).getResponse().getContentAsString();
        String etag = itinerary(id).getResponse().getHeader(HttpHeaders.ETAG);

        assertThat(delete("/api/v1/trips/" + id, owner.bearer())).hasStatus(HttpStatus.NO_CONTENT);

        DocumentContext list = JsonPath.parse(get(TRASH, owner.bearer()).getResponse().getContentAsString());
        assertThat(list.<Integer>read("$.retentionDays")).isEqualTo(30);
        assertThat(list.<List<String>>read("$.items[*].id")).containsExactly(id.toString());
        assertThat(list.<String>read("$.items[0].title")).isEqualTo(trip.getTitle());
        assertThat(list.<Integer>read("$.items[0].stopCount")).isEqualTo(2);
        assertThat(list.<Integer>read("$.items[0].days")).isEqualTo(4);
        assertThat(list.<String>read("$.items[0].coverSrc")).contains(photo.toString());
        assertThat(list.<List<Object>>read("$.items[0].trace")).hasSize(2);
        assertThat(Duration.between(Instant.parse(list.read("$.items[0].deletedAt")),
                Instant.parse(list.read("$.items[0].purgeAt")))).isEqualTo(Duration.ofDays(30));

        MvcTestResult restored = restore(id, owner.bearer());
        assertThat(restored).hasStatus(HttpStatus.OK);
        DocumentContext body = JsonPath.parse(restored.getResponse().getContentAsString());
        assertThat(body.<String>read("$.visibility")).isEqualTo("PRIVATE");
        assertThat(body.<Boolean>read("$.canEdit")).isTrue();
        assertThat(itinerary(id).getResponse().getContentAsString()).isEqualTo(before);
        assertThat(get(TRASH, owner.bearer())).bodyJson().extractingPath("$.items").asArray().isEmpty();
        assertThat(get("/api/v1/public/trips/" + trip.getSlug(), null)).hasStatus(HttpStatus.NOT_FOUND);

        // El editor que se quedó abierto no guarda encima; con el ETag que da la restauración, sí.
        assertThat(describe(id, etag)).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(describe(id, restored.getResponse().getHeader(HttpHeaders.ETAG)))
                .hasStatus(HttpStatus.OK);
        assertThat(restore(id, owner.bearer())).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void forEverythingElseATripInTheTrashDoesNotExist() throws Exception {
        Trip trip = publicTrip();
        jdbc.update("UPDATE trip SET featured = true WHERE id = ?", trip.getId());
        assertThat(mvc.put().uri("/api/v1/me/highlights").header(HttpHeaders.AUTHORIZATION, owner.bearer())
                .contentType(MediaType.APPLICATION_JSON).content("{\"tripIds\":[\"" + trip.getId() + "\"]}"))
                .hasStatus(HttpStatus.OK);
        List<String> lists = List.of("/api/v1/public/users/" + owner.username(),
                "/api/v1/public/trips?size=50", "/api/v1/public/catalog");
        for (String list : lists) {
            assertThat(get(list, null).getResponse().getContentAsString()).as(list).contains(trip.getSlug());
        }
        assertThat(get("/t/" + trip.getSlug(), null).getResponse().getContentAsString()).contains(trip.getTitle());

        assertThat(delete("/api/v1/trips/" + trip.getId(), owner.bearer())).hasStatus(HttpStatus.NO_CONTENT);

        for (String list : lists) {
            assertThat(get(list, null).getResponse().getContentAsString()).as(list).doesNotContain(trip.getSlug());
        }
        DocumentContext profile = JsonPath.parse(get(lists.getFirst(), null).getResponse().getContentAsString());
        assertThat(profile.<List<Integer>>read("$.stats[*]")).containsOnly(0);
        assertThat(profile.<List<Object>>read("$.highlights")).isEmpty();
        assertThat(get("/api/v1/trips", owner.bearer()).getResponse().getContentAsString())
                .doesNotContain(trip.getId().toString());
        assertThat(get("/api/v1/admin/trips?size=100", admin).getResponse().getContentAsString())
                .doesNotContain(trip.getId().toString());
        assertThat(get("/t/" + trip.getSlug(), null).getResponse().getContentAsString())
                .doesNotContain(trip.getTitle());

        // Aunque la fila dijera que es público: lo que manda es la fecha.
        jdbc.update("UPDATE trip SET visibility = 'PUBLIC', featured = true WHERE id = ?", trip.getId());
        for (String list : lists) {
            assertThat(get(list, null).getResponse().getContentAsString()).as(list).doesNotContain(trip.getSlug());
        }
        assertThat(JsonPath.<List<Integer>>read(get(lists.getFirst(), null).getResponse().getContentAsString(),
                "$.stats[*]")).containsOnly(0);

        String base = "/api/v1/trips/" + trip.getId();
        String proposal = base + "/stop-proposals/" + UUID.randomUUID();
        for (String bearer : List.of(owner.bearer(), other.bearer(), admin)) {
            for (String path : List.of(base, base + "/itinerary", base + "/geometry", base + "/suggested-order",
                    base + "/share-links", base + "/stop-proposals", "/api/v1/public/trips/" + trip.getSlug(),
                    "/api/v1/public/trips/" + trip.getSlug() + "/geometry")) {
                assertThat(get(path, bearer)).as(path).hasStatus(HttpStatus.NOT_FOUND);
            }
            assertThat(send(HttpMethod.PATCH, base, bearer, "{\"title\":\"Otro\"}")).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(send(HttpMethod.PUT, base + "/itinerary", bearer, "{\"chapters\":[]}"))
                    .hasStatus(HttpStatus.NOT_FOUND);
            assertThat(send(HttpMethod.POST, base + "/duplicate", bearer,
                    "{\"title\":\"Copia\",\"startDate\":\"2027-01-01\"}")).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(send(HttpMethod.POST, base + "/share-links", bearer, "{\"expiry\":\"NEVER\"}"))
                    .hasStatus(HttpStatus.NOT_FOUND);
            assertThat(send(HttpMethod.POST, base + "/stop-proposals", bearer, "{\"photoIds\":[\""
                    + UUID.randomUUID() + "\"]}")).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(send(HttpMethod.POST, proposal + "/discard", bearer, "{}")).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(mvc.post().uri(base + "/photos").multipart()
                    .file(new MockMultipartFile("file", "f.jpg", "image/jpeg", new byte[] {1}))
                    .header(HttpHeaders.AUTHORIZATION, bearer)).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(delete(base, bearer)).hasStatus(HttpStatus.NOT_FOUND);
        }
        assertThat(send(HttpMethod.POST, "/api/v1/admin/trips/" + trip.getId() + "/unpublish", admin, "{}"))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void onlyTheOwnerSeesRestoresAndEmptiesTheirTrash() throws Exception {
        UUID id = publicTrip().getId();
        // La borra un administrador: va a la papelera del dueño, no a la suya.
        assertThat(delete("/api/v1/trips/" + id, other.bearer())).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(delete("/api/v1/trips/" + id, admin)).hasStatus(HttpStatus.NO_CONTENT);

        for (String stranger : List.of(other.bearer(), admin)) {
            assertThat(get(TRASH, stranger)).bodyJson().extractingPath("$.items").asArray().isEmpty();
            assertThat(restore(id, stranger)).hasStatus(HttpStatus.NOT_FOUND);
            assertThat(delete(TRASH + "/" + id, stranger)).hasStatus(HttpStatus.NOT_FOUND);
        }
        assertThat(get(TRASH, null)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri(TRASH + "/" + id + "/restore")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.delete().uri(TRASH + "/" + id)).hasStatus(HttpStatus.UNAUTHORIZED);

        assertThat(delete(TRASH + "/" + id, owner.bearer())).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(rows(id)).isZero();
        assertThat(delete(TRASH + "/" + id, owner.bearer())).hasStatus(HttpStatus.NOT_FOUND);

        UUID alive = publicTrip().getId();
        assertThat(delete(TRASH + "/" + alive, owner.bearer())).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(restore(alive, owner.bearer())).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(trips.findById(alive).orElseThrow().getVisibility()).isEqualTo(Trip.Visibility.PUBLIC);
    }

    @Test
    void aWithdrawnTripIsStillWithdrawnAfterTheTrash() throws Exception {
        UUID id = publicTrip().getId();
        jdbc.update("UPDATE trip SET visibility = 'PRIVATE', withdrawn_at = now() WHERE id = ?", id);
        assertThat(delete("/api/v1/trips/" + id, owner.bearer())).hasStatus(HttpStatus.NO_CONTENT);

        MvcTestResult restored = restore(id, owner.bearer());

        assertThat(restored).hasStatus(HttpStatus.OK).bodyJson().extractingPath("$.withdrawnAt").isNotNull();
        assertThat(mvc.patch().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, owner.bearer())
                .header(HttpHeaders.IF_MATCH, restored.getResponse().getHeader(HttpHeaders.ETAG))
                .contentType(MediaType.APPLICATION_JSON).content("{\"visibility\":\"PUBLIC\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
    }

    @Test
    void aSlugInTheTrashStaysTaken() throws Exception {
        String body = "{\"title\":\"Papelera " + UUID.randomUUID() + "\",\"visibility\":\"PRIVATE\"}";
        MvcTestResult first = send(HttpMethod.POST, "/api/v1/trips", owner.bearer(), body);
        assertThat(first).hasStatus(HttpStatus.CREATED);
        String created = first.getResponse().getContentAsString();
        assertThat(delete("/api/v1/trips/" + JsonPath.read(created, "$.id"), owner.bearer()))
                .hasStatus(HttpStatus.NO_CONTENT);

        MvcTestResult second = send(HttpMethod.POST, "/api/v1/trips", owner.bearer(), body);
        assertThat(second).hasStatus(HttpStatus.CREATED);
        assertThat(JsonPath.<String>read(second.getResponse().getContentAsString(), "$.slug"))
                .isEqualTo(JsonPath.<String>read(created, "$.slug") + "-2");
    }

    @Test
    void thePurgeOnlyDeletesWhatIsDueAndOneFailureDoesNotStopTheRest() {
        UUID due = trashed();
        UUID failing = trashed();
        UUID alsoDue = trashed();
        UUID recent = trashed();
        UUID alive = publicTrip().getId();
        Instant now = Instant.now();
        for (UUID id : List.of(due, failing, alsoDue)) {
            jdbc.update("UPDATE trip SET deleted_at = ? WHERE id = ?",
                    java.sql.Timestamp.from(now.minus(30, ChronoUnit.DAYS)), id);
        }
        jdbc.update("UPDATE trip SET deleted_at = ? WHERE id = ?",
                java.sql.Timestamp.from(now.minus(30, ChronoUnit.DAYS).plusSeconds(60)), recent);
        jdbc.update("INSERT INTO user_quota (user_id, trips_used) VALUES (?, 5)", owner.id());
        jdbc.execute("CREATE TABLE purge_blocker (trip_id uuid REFERENCES trip (id))");
        try {
            jdbc.update("INSERT INTO purge_blocker VALUES (?)", failing);

            assertThat(trash.purge(now)).isEqualTo(2);
            assertThat(rows(due) + rows(alsoDue)).isZero();
            assertThat(rows(failing) + rows(recent) + rows(alive)).isEqualTo(3);
            assertThat(tripsUsed()).isEqualTo(3);
        } finally {
            jdbc.execute("DROP TABLE purge_blocker");
        }
        assertThat(trash.purge(now)).isEqualTo(1);
        assertThat(trash.purge(now)).isZero();
        assertThat(tripsUsed()).isEqualTo(2);
    }

    /** La purga ya ha elegido el viaje cuando se restaura: tiene que dejarlo entero. */
    @Test
    void aTripRestoredWhileThePurgeWaitsIsNotDeleted() {
        UUID id = trashed();
        jdbc.update("UPDATE trip SET deleted_at = now() - interval '31 days' WHERE id = ?", id);

        CompletableFuture<Integer> purge = whileTheAccountIsLocked(() -> trash.purge(Instant.now()),
                () -> jdbc.update("UPDATE trip SET deleted_at = NULL WHERE id = ?", id));

        assertThat(purge.join()).isZero();
        assertThat(rows(id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?", Integer.class, id)).isEqualTo(1);
    }

    @Test
    void thePurgeAndDeletingForeverAtOnceFreeTheQuotaOnce() {
        UUID id = trashed();
        jdbc.update("UPDATE trip SET deleted_at = now() - interval '31 days' WHERE id = ?", id);
        jdbc.update("INSERT INTO user_quota (user_id, trips_used) VALUES (?, 5)", owner.id());

        CompletableFuture<Integer> purge = new TransactionTemplate(transactionManager).execute(status -> {
            lockAccount();
            CompletableFuture<Integer> purging = CompletableFuture.supplyAsync(() -> trash.purge(Instant.now()));
            CompletableFuture<Integer> deleting = CompletableFuture.supplyAsync(
                    () -> delete(TRASH + "/" + id, owner.bearer()).getResponse().getStatus());
            LockWaits.untilDoneOrWaiting(jdbc, CompletableFuture.anyOf(purging, deleting), 2);
            return purging.thenCombine(deleting, (purged, code) -> purged + (code == 204 ? 1 : 0));
        });

        assertThat(purge.join()).isEqualTo(1);
        assertThat(tripsUsed()).isEqualTo(4);
    }

    /** Gane quien gane, el viaje queda entero: o el itinerario de antes o el nuevo, y en la papelera. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void savingTheItineraryWhileTheTripIsTrashedLeavesItWhole(boolean trashFirst) {
        UUID id = publicTrip().getId();
        String etag = itinerary(id).getResponse().getHeader(HttpHeaders.ETAG);
        Supplier<Integer> trashing = () -> delete("/api/v1/trips/" + id, owner.bearer()).getResponse().getStatus();
        Supplier<Integer> saving = () -> mvc.put().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, owner.bearer()).header(HttpHeaders.IF_MATCH, etag)
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"chapters":[{"id":null,"title":"Costa","color":"#c2410c","stops":[
                          {"id":"%s","slug":"reikiavik","name":"Reikiavik","title":"Reikiavik","country":"IS",
                           "coords":[-21.94,64.14],"dayStart":1,"body":"","arrivalMode":null,"arrivalVia":[],"photos":[]}
                        ]}]}""".formatted(UUID.randomUUID())).exchange().getResponse().getStatus();

        // Los dos pasan la autorización y esperan a la fila del viaje; Postgres los atiende por orden de llegada.
        List<CompletableFuture<Integer>> both = new TransactionTemplate(transactionManager).execute(status -> {
            jdbc.queryForList("SELECT id FROM trip WHERE id = ? FOR UPDATE", id);
            CompletableFuture<Integer> first = CompletableFuture.supplyAsync(trashFirst ? trashing : saving);
            LockWaits.untilDoneOrWaiting(jdbc, first, 1);
            CompletableFuture<Integer> second = CompletableFuture.supplyAsync(trashFirst ? saving : trashing);
            LockWaits.untilDoneOrWaiting(jdbc, second, 2);
            assertThat(first).isNotDone();
            assertThat(second).isNotDone();
            return List.of(first, second);
        });

        assertThat(both.get(0).join()).isEqualTo(trashFirst ? 204 : 200);
        assertThat(both.get(1).join()).isEqualTo(trashFirst ? 412 : 204);
        assertThat(jdbc.queryForList("""
                SELECT s.country || ' ' || (t.deleted_at IS NOT NULL) || ' ' || t.visibility
                FROM trip t JOIN chapter c ON c.trip_id = t.id JOIN stop s ON s.chapter_id = c.id
                WHERE t.id = ?""", String.class, id)).containsExactly((trashFirst ? "ES" : "IS") + " true PRIVATE");
        assertThat(restore(id, owner.bearer())).hasStatus(HttpStatus.OK);
        assertThat(itinerary(id)).hasStatus(HttpStatus.OK);
    }

    /** Se salta la que alguien tiene bloqueada, como quien borra una cuenta, y la deja para la siguiente pasada. */
    @Test
    void expiredBackupsArePurgedWithTheTrash() {
        UUID expired = backup(publicTrip().getId(), "30 days 1 minute");
        UUID recent = backup(publicTrip().getId(), "29 days");
        UUID locked = backup(publicTrip().getId(), "31 days");
        TripTrashPurge purge = new TripTrashPurge(trash, backups);

        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            jdbc.queryForList("SELECT trip_id FROM itinerary_backup WHERE trip_id = ? FOR UPDATE", locked);
            CompletableFuture.runAsync(purge::scheduled).orTimeout(20, java.util.concurrent.TimeUnit.SECONDS).join();
        });
        assertThat(backedUp()).contains(recent, locked).doesNotContain(expired);

        purge.scheduled();
        assertThat(backedUp()).contains(recent).doesNotContain(locked);
        assertThat(rows(expired)).isEqualTo(1);
    }

    private UUID backup(UUID trip, String age) {
        jdbc.update("""
                INSERT INTO itinerary_backup (trip_id, title, itinerary, saved_at)
                VALUES (?, 'Copia', '{"chapters": []}', now() - ?::interval)""", trip, age);
        return trip;
    }

    private List<UUID> backedUp() {
        return jdbc.queryForList("SELECT trip_id FROM itinerary_backup", UUID.class);
    }

    /** Borrar una cuenta bloquea su fila y luego sus viajes; la papelera tiene que seguir ese orden. */
    @ParameterizedTest
    @ValueSource(strings = {"trash", "restore", "forever", "purge"})
    void changingTheTrashWhileTheAccountIsDeletedDoesNotDeadlock(String operation) {
        UUID id = "trash".equals(operation) ? publicTrip().getId() : trashed();
        jdbc.update("UPDATE trip SET deleted_at = now() - interval '31 days' WHERE id = ? AND deleted_at IS NOT NULL",
                id);
        jdbc.update("INSERT INTO user_quota (user_id, trips_used) VALUES (?, 1)", owner.id());

        CompletableFuture<Integer> result = whileTheAccountIsLocked(() -> switch (operation) {
            case "trash" -> delete("/api/v1/trips/" + id, owner.bearer()).getResponse().getStatus();
            case "restore" -> restore(id, owner.bearer()).getResponse().getStatus();
            case "forever" -> delete(TRASH + "/" + id, owner.bearer()).getResponse().getStatus();
            default -> trash.purge(Instant.now());
        }, () -> jdbc.update("DELETE FROM app_user WHERE id = ?", owner.id()));

        assertThat(result.join()).isEqualTo("purge".equals(operation) ? 0 : 404);
        assertThat(rows(id)).isZero();
    }

    /** Lanza {@code work} con la cuenta bloqueada, espera a que se pare en ella y hace {@code meanwhile}. */
    private <T> CompletableFuture<T> whileTheAccountIsLocked(Supplier<T> work, Runnable meanwhile) {
        return new TransactionTemplate(transactionManager).execute(status -> {
            lockAccount();
            CompletableFuture<T> running = CompletableFuture.supplyAsync(work);
            LockWaits.untilDoneOrWaiting(jdbc, running, 1);
            assertThat(running).isNotDone();
            meanwhile.run();
            return running;
        });
    }

    private void lockAccount() {
        jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", owner.id());
    }

    private Trip publicTrip() {
        return fixtures.trip(owner, Trip.Kind.JOURNEY, Trip.Visibility.PUBLIC, null, At.of("ES", 1));
    }

    private UUID trashed() {
        UUID id = publicTrip().getId();
        assertThat(delete("/api/v1/trips/" + id, owner.bearer())).hasStatus(HttpStatus.NO_CONTENT);
        return id;
    }

    private int rows(UUID id) {
        return jdbc.queryForObject("SELECT count(*) FROM trip WHERE id = ?", Integer.class, id);
    }

    private int tripsUsed() {
        return jdbc.queryForObject("SELECT trips_used FROM user_quota WHERE user_id = ?", Integer.class, owner.id());
    }

    private MvcTestResult itinerary(UUID id) {
        return get("/api/v1/trips/" + id + "/itinerary", owner.bearer());
    }

    private MvcTestResult describe(UUID id, String etag) {
        return mvc.patch().uri("/api/v1/trips/" + id)
                .header(HttpHeaders.AUTHORIZATION, owner.bearer()).header(HttpHeaders.IF_MATCH, etag)
                .contentType(MediaType.APPLICATION_JSON).content("{\"description\":\"Otra\"}").exchange();
    }

    private MvcTestResult restore(UUID id, String bearer) {
        return mvc.post().uri(TRASH + "/" + id + "/restore").header(HttpHeaders.AUTHORIZATION, bearer).exchange();
    }

    private MvcTestResult get(String path, String bearer) {
        var request = mvc.get().uri(path);
        return (bearer == null ? request : request.header(HttpHeaders.AUTHORIZATION, bearer)).exchange();
    }

    private MvcTestResult delete(String path, String bearer) {
        return mvc.delete().uri(path).header(HttpHeaders.AUTHORIZATION, bearer).exchange();
    }

    private MvcTestResult send(HttpMethod method, String path, String bearer, String body) {
        return mvc.method(method).uri(path).header(HttpHeaders.AUTHORIZATION, bearer)
                .header(HttpHeaders.IF_MATCH, "\"1\"").contentType(MediaType.APPLICATION_JSON).content(body)
                .exchange();
    }

    private String admin(UUID id) {
        jdbc.update("UPDATE app_user SET role = 'ADMIN' WHERE id = ?", id);
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("ADMIN")).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), claims)).getTokenValue();
    }
}
