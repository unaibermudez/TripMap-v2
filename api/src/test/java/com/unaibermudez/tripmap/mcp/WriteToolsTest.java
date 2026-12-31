package com.unaibermudez.tripmap.mcp;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.McpTestTokens;
import com.unaibermudez.tripmap.mcp.McpClient.Era;
import com.unaibermudez.tripmap.trips.LockWaits;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/** Qué puede crear y cambiar un asistente, y qué no (ADR 0011). */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class WriteToolsTest {

    private static final String PHOTOS = """
            [{"src": "https://example.com/a.jpg", "caption": "En la playa", "width": 1600, "height": 900}]""";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private JdbcTemplate template;

    @Autowired
    private TransactionTemplate transactions;

    private McpClient client;
    /** Sin permiso para publicar. */
    private McpTestTokens.Connected ana;
    private UUID trip;
    private UUID chapter;
    private UUID first;
    private UUID second;

    @BeforeEach
    void connect() {
        client = new McpClient(mvc);
        ana = McpTestTokens.connect(jdbc, user("USER"), false, false);
        trip = trip(ana.userId(), "PRIVATE");
        chapter = UUID.randomUUID();
        jdbc.sql("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (:id, :trip, 0, 'Capítulo', '#112233')")
                .param("id", chapter).param("trip", trip).update();
        first = stop(0, null);
        second = stop(1, "CAR");
    }

    // --- Crear ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void createsAPrivateTrip(Era era) {
        JsonNode created = call(era, "create_trip", Map.of("title", "Japón", "startDate", "2027-04-01")).json();

        assertThat(created.get("version").asLong()).isZero();
        assertThat(jdbc.sql("SELECT owner_id, title, visibility, start_date::text AS start FROM trip WHERE id = :id")
                .param("id", UUID.fromString(created.get("id").asString())).query().singleRow())
                .containsEntry("owner_id", ana.userId()).containsEntry("title", "Japón")
                .containsEntry("visibility", "PRIVATE").containsEntry("start", "2027-04-01");
    }

    @Test
    void creatingFollowsTheRulesOfTheWeb() {
        assertRejected(call("create_trip", Map.of("title", " ")), "/title");
        assertRejected(call("create_trip", Map.of("title", "a".repeat(201))), "/title");
        assertRejected(call("create_trip", Map.of("title", "Viaje", "startDate", "mañana")), "startDate");
        assertThat(tripsOf(ana)).isEqualTo(1);
    }

    @Test
    void creatingCountsForTheLimitOfTheAccount() {
        call("create_trip", Map.of("title", "Primero")).json();
        jdbc.sql("UPDATE user_quota SET trips_used = trips_used + 19 WHERE user_id = :id").param("id", ana.userId())
                .update();
        assertRejected(call("create_trip", Map.of("title", "Uno más")), "límite de tu cuenta");
        assertThat(tripsOf(ana)).isEqualTo(2);
    }

    // --- Ni visibilidad, ni enlaces, ni fotos por ninguna entrada ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void unknownFieldsAreRejected(Era era) {
        for (String field : List.of("visibility", "featured", "slug", "photos", "shareLink")) {
            assertNotAccepted(era, "create_trip", Map.of("title", "Viaje", field, "PUBLIC"));
            assertNotAccepted(era, "update_trip", edit(Map.of("title", "Otro", field, "PUBLIC")));
            assertNotAccepted(era, "replace_itinerary", edit(Map.of("chapters", List.of(), field, "PUBLIC")));
        }
        assertNotAccepted(era, "update_stop", edit(Map.of("stop", second, "changes", Map.of("photos", List.of()))));
        Map<String, Object> withPhotos = new HashMap<>(stopInput(first, null));
        withPhotos.put("photos", List.of());
        assertNotAccepted(era, "replace_itinerary", edit(Map.of("chapters", chapters(withPhotos))));

        assertThat(tripsOf(ana)).isEqualTo(1);
        assertUntouched();
    }

    // --- Solo los propios ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void onlyOwnTripsCanBeEdited(Era era) {
        var admin = McpTestTokens.connect(jdbc, user("ADMIN"), true, true);
        UUID someone = user("USER");
        UUID trashed = trip(ana.userId(), "PRIVATE");
        jdbc.sql("UPDATE trip SET deleted_at = now() WHERE id = :id").param("id", trashed).update();

        for (UUID id : List.of(trip(someone, "PUBLIC"), trip(someone, "PRIVATE"), trashed, UUID.randomUUID())) {
            assertNotFound(era, ana, id);
        }
        assertNotFound(era, admin, trip(someone, "PUBLIC"));
        assertNotFound(era, admin, trip);
        assertUntouched();
    }

    private void assertNotFound(Era era, McpTestTokens.Connected who, UUID id) {
        edits().forEach((tool, arguments) -> {
            Map<String, Object> sent = new HashMap<>(arguments);
            sent.put("id", id);
            var answer = client.call(era, who.token(), tool, sent);
            assertThat(answer.error()).as(tool).isTrue();
            assertThat(answer.text()).as(tool).isEqualTo("Viaje no encontrado");
        });
    }

    // --- Lo que ya ven otros ---

    @ParameterizedTest
    @ValueSource(strings = {"PUBLIC", "LINK", "plantilla", "enlace"})
    void whatOthersSeeNeedsThePermissionToPublish(String how) {
        switch (how) {
            case "plantilla" -> jdbc.sql("UPDATE trip SET kind = 'TEMPLATE', visibility = 'PUBLIC' WHERE id = :id")
                    .param("id", trip).update();
            case "enlace" -> link("now() + interval '1 day'", "NULL");
            default -> visibility(how);
        }
        edits().forEach((tool, arguments) -> assertRejected(call(tool, arguments), "permiso de publicar"));
        assertUntouched();

        var publisher = McpTestTokens.connect(jdbc, ana.userId(), true, false);
        long version = 0;
        for (var edit : edits().entrySet()) {
            Map<String, Object> sent = new HashMap<>(edit.getValue());
            sent.put("version", version);
            version = client.call(Era.MODERN, publisher.token(), edit.getKey(), sent).json().get("version").asLong();
        }
        assertThat(version).isEqualTo(3);
    }

    @Test
    void aRevokedOrExpiredLinkDoesNotCount() {
        link("NULL", "now()");
        link("now() - interval '1 day'", "NULL");
        assertThat(call("update_trip", edit(Map.of("title", "Otro"))).json().get("version").asLong()).isEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"publicar", "enlazar"})
    void editingWhileItIsBeingPublishedIsRejected(String how) throws Exception {
        List<CompletableFuture<McpClient.Answer>> edit = new ArrayList<>();
        transactions.executeWithoutResult(status -> {
            // Sin tocar la versión: lo que para la edición tiene que ser que ya lo ven otros.
            if (how.equals("publicar")) {
                visibility("PUBLIC");
            } else {
                link("NULL", "NULL");
            }
            edit.add(CompletableFuture.supplyAsync(() -> call("update_trip", edit(Map.of("title", "Otro")))));
            LockWaits.untilDoneOrWaiting(template, edit.getFirst(), 1);
            assertThat(edit.getFirst()).isNotDone();
        });
        assertRejected(edit.getFirst().get(20, TimeUnit.SECONDS), "permiso de publicar");
        assertUntouched();
    }

    // --- La versión ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void theVersionIsRequiredAndHasToBeTheCurrentOne(Era era) {
        jdbc.sql("UPDATE trip SET version = 4 WHERE id = :id").param("id", trip).update();
        edits().forEach((tool, arguments) -> {
            for (long version : new long[] {3, 5}) {
                Map<String, Object> sent = new HashMap<>(arguments);
                sent.put("version", version);
                assertRejected(call(era, tool, sent), "versión 4");
            }
            Map<String, Object> without = new HashMap<>(arguments);
            without.remove("version");
            assertNotAccepted(era, tool, without);
        });
        assertThat(title()).isEqualTo("Viaje");
    }

    @Test
    void ofTwoEditsAtOnceOnlyOneIsSaved() throws Exception {
        List<CompletableFuture<McpClient.Answer>> edits = new ArrayList<>();
        transactions.executeWithoutResult(status -> {
            template.queryForList("SELECT id FROM trip WHERE id = ? FOR UPDATE", trip);
            edits.add(CompletableFuture.supplyAsync(() -> call("update_trip", edit(Map.of("title", "Uno")))));
            edits.add(CompletableFuture.supplyAsync(() -> call("update_stop",
                    edit(Map.of("stop", second, "changes", Map.of("title", "Dos"))))));
            LockWaits.untilDoneOrWaiting(template, CompletableFuture.anyOf(edits.toArray(CompletableFuture[]::new)), 2);
        });
        List<McpClient.Answer> answers = new ArrayList<>();
        for (var edit : edits) {
            answers.add(edit.get(20, TimeUnit.SECONDS));
        }
        assertThat(answers).filteredOn(answer -> !answer.error()).hasSize(1);
        assertThat(answers).filteredOn(McpClient.Answer::error).singleElement()
                .satisfies(answer -> assertRejected(answer, "versión 1"));
    }

    // --- Los datos del viaje ---

    @Test
    void updatingChangesOnlyWhatIsSent() {
        jdbc.sql("UPDATE trip SET description = 'Antes', start_date = '2026-01-01' WHERE id = :id").param("id", trip)
                .update();
        Map<String, Object> arguments = edit(Map.of("title", "Otro"));
        arguments.put("startDate", null);

        assertThat(call("update_trip", arguments).json().get("version").asLong()).isEqualTo(1);

        assertThat(jdbc.sql("SELECT title, description, start_date, visibility FROM trip WHERE id = :id")
                .param("id", trip).query().singleRow()).containsEntry("title", "Otro")
                .containsEntry("description", "Antes").containsEntry("start_date", null)
                .containsEntry("visibility", "PRIVATE");
        assertRejected(call("update_trip", Map.of("id", trip, "version", 1, "title", "")), "/title");
    }

    // --- La ruta ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void replacingTheRouteKeepsThePhotosAndNamesTheNewStops(Era era) {
        photos(second);
        Map<String, Object> added = stopInput(null, "train");
        added.put("name", "San Sebastián");

        assertThat(call(era, "replace_itinerary", edit(Map.of("chapters",
                chapters(stopInput(first, null), added, stopInput(second, "car"))))).json().get("version").asLong())
                .isEqualTo(1);

        List<Map<String, Object>> stops = jdbc.sql("""
                SELECT id, slug, jsonb_array_length(photos) AS photos FROM stop WHERE trip_id = :trip
                ORDER BY position""").param("trip", trip).query().listOfRows();
        assertThat(stops).extracting(stop -> stop.get("photos")).containsExactly(0, 0, 1);
        assertThat(stops).extracting(stop -> stop.get("slug")).containsExactly("s-" + first, "san-sebastian",
                "s-" + second);
        assertThat(stops.get(2)).containsEntry("id", second);
    }

    @Test
    void removingAStopWithPhotosIsRejected() {
        photos(second);
        assertRejected(call("replace_itinerary", edit(Map.of("chapters", chapters(stopInput(first, null))))),
                second.toString());
        assertRejected(call("replace_itinerary", edit(Map.of("chapters", List.of()))), "fotos");
        assertUntouched();

        assertThat(call("replace_itinerary", edit(Map.of("chapters", chapters(stopInput(second, null))))).error())
                .isFalse();
        assertThat(jdbc.sql("SELECT id FROM stop WHERE trip_id = :trip").param("trip", trip).query(UUID.class).list())
                .containsExactly(second);
    }

    @Test
    void theRouteFollowsTheRulesOfTheWeb() {
        Map<String, Object> wrong = stopInput(second, null);
        wrong.put("country", "España");
        var answer = call("replace_itinerary", edit(Map.of("chapters", chapters(stopInput(first, null), wrong))));
        assertRejected(answer, "/chapters/0/stops/1/country");
        assertRejected(answer, "/chapters/0/stops/1/arrivalMode");

        assertRejected(call("replace_itinerary", edit(Map.of("chapters",
                chapters(stopInput(UUID.randomUUID(), null), stopInput(second, "car"))))), "/chapters/0/stops/0/id");
        assertRejected(call("replace_itinerary", edit(Map.of("chapters",
                chapters(stopInput(first, null), stopInput(first, "car"))))), "/chapters/0/stops/1");
        assertUntouched();
    }

    // --- Una parada ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void updatingAStopChangesOnlyWhatIsSent(Era era) {
        photos(second);
        assertThat(call(era, "update_stop", edit(Map.of("stop", second, "changes",
                Map.of("body", "Un relato", "dayStart", 2, "coords", List.of(3.5, 42.5))))).json().get("version")
                .asLong()).isEqualTo(1);

        assertThat(jdbc.sql("""
                SELECT body, day_start, name, arrival_mode, slug, ST_X(point::geometry) AS lng,
                    jsonb_array_length(photos) AS photos
                FROM stop WHERE id = :id""").param("id", second).query().singleRow())
                .containsEntry("body", "Un relato").containsEntry("name", "Parada")
                .containsEntry("arrival_mode", "CAR").containsEntry("slug", "s-" + second)
                .containsEntry("lng", 3.5).containsEntry("photos", 1);
        assertThat(jdbc.sql("SELECT body FROM stop WHERE id = :id").param("id", first).query(String.class).single())
                .isEmpty();
    }

    @Test
    void aWrongStopIsNotSaved() {
        assertRejected(call("update_stop", edit(Map.of("stop", UUID.randomUUID(), "changes", Map.of("body", "x")))),
                "Parada no encontrada");
        assertRejected(call("update_stop", edit(Map.of("stop", second, "changes", Map.of("dayStart", 0)))),
                "/chapters/0/stops/1/dayStart");
        assertRejected(call("update_stop", edit(Map.of("stop", second, "changes", Map.of("dayStart", 99_999_999_999L)))),
                "números");
        assertUntouched();
    }

    // --- Lo que se dice y lo que se apunta ---

    @Test
    void theDescriptionsWarnOfWhatTheyOverwrite() {
        Map<String, String> descriptions = new HashMap<>();
        client.result(Era.MODERN, ana.token(), "tools/list", Map.of()).get("tools").forEach(
                tool -> descriptions.put(tool.get("name").asString(), tool.get("description").asString()));
        assertThat(edits().keySet()).allSatisfy(tool -> assertThat(descriptions.get(tool))
                .containsIgnoringCase("sobrescrib").doesNotContain("  ")
                .contains("datos", "Tú no puedes deshacerlo", "Si hay copia", "desde el editor, durante 30 días", "quizá sin sus últimos retoques"));
        assertThat(descriptions.get("replace_itinerary")).containsIgnoringCase("si quitas una parada que tiene fotos falla")
                .contains("`subtitle`", "`dayEnd`", "`arrivalVia`", "no reutilices el id");
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void onlySearchingPlacesAndPublishingReachBeyondTripMap(Era era) {
        String token = McpTestTokens.connect(jdbc, ana.userId(), true, true).token();
        Map<String, Boolean> openWorld = new HashMap<>();
        client.result(era, token, "tools/list", Map.of()).get("tools").forEach(tool -> openWorld.put(
                tool.get("name").asString(), tool.at("/annotations/openWorldHint").asBoolean()));
        assertThat(openWorld).containsEntry("search_places", true).containsEntry("update_trip", false)
                .containsEntry("get_trip", false).containsEntry("set_visibility", true)
                .containsEntry("create_share_link", true).containsEntry("revoke_share_links", false)
                .containsEntry("trash_trip", false);
    }

    @Test
    void whatIsSentIsNotLogged(CapturedOutput output) {
        String secret = "secreto-" + UUID.randomUUID();
        call("update_trip", edit(Map.of("title", secret, "startDate", secret)));
        call("update_stop", edit(Map.of("stop", second, "changes", Map.of("body", secret, "country", secret))));
        call("update_stop", edit(Map.of("stop", second, "changes", Map.of("body", secret))));
        assertThat(output.getAll()).doesNotContain(secret);
    }

    // --- Ayudas ---

    /** Una edición válida con cada herramienta que cambia un viaje. */
    private Map<String, Map<String, Object>> edits() {
        Map<String, Map<String, Object>> edits = new LinkedHashMap<>();
        edits.put("update_trip", edit(Map.of("title", "Otro")));
        edits.put("replace_itinerary", edit(Map.of("chapters", chapters(stopInput(first, null),
                stopInput(second, "train")))));
        edits.put("update_stop", edit(Map.of("stop", second, "changes", Map.of("body", "Nuevo"))));
        return edits;
    }

    private Map<String, Object> edit(Map<String, Object> arguments) {
        Map<String, Object> sent = new HashMap<>(arguments);
        sent.put("id", trip);
        sent.put("version", 0);
        return sent;
    }

    @SafeVarargs
    private List<Object> chapters(Map<String, Object>... stops) {
        return List.of(Map.of("id", chapter, "title", "Capítulo", "color", "#112233", "stops", List.of(stops)));
    }

    private static Map<String, Object> stopInput(UUID id, String arrivalMode) {
        Map<String, Object> stop = new HashMap<>(Map.of("name", "Parada", "title", "Parada", "country", "ES",
                "coords", List.of(2.5, 41.5), "dayStart", 1, "body", ""));
        if (id != null) {
            stop.put("id", id);
        }
        if (arrivalMode != null) {
            stop.put("arrivalMode", arrivalMode);
        }
        return stop;
    }

    private McpClient.Answer call(String tool, Map<String, Object> arguments) {
        return call(Era.MODERN, tool, arguments);
    }

    private McpClient.Answer call(Era era, String tool, Map<String, Object> arguments) {
        return client.call(era, ana.token(), tool, arguments);
    }

    private static void assertRejected(McpClient.Answer answer, String reason) {
        assertThat(answer.error()).as(answer.text()).isTrue();
        assertThat(answer.text()).contains(reason);
    }

    /** Lo para el esquema: puede ser un error de la herramienta o del protocolo. */
    private void assertNotAccepted(Era era, String tool, Map<String, Object> arguments) {
        String body = McpClient.body(client.send(era, ana.token(), "tools/call",
                Map.of("name", tool, "arguments", arguments)));
        assertThat(body).as(tool + " " + arguments).containsAnyOf("\"isError\":true", "\"error\":{");
        assertThat(body).doesNotContain(McpDispatcher.FAILED);
    }

    private void assertUntouched() {
        assertThat(jdbc.sql("SELECT version FROM trip WHERE id = :id").param("id", trip).query(Long.class).single())
                .isZero();
        assertThat(title()).isEqualTo("Viaje");
        assertThat(jdbc.sql("SELECT count(*) FROM stop WHERE trip_id = :id AND body = ''").param("id", trip)
                .query(Integer.class).single()).isEqualTo(2);
    }

    private String title() {
        return jdbc.sql("SELECT title FROM trip WHERE id = :id").param("id", trip).query(String.class).single();
    }

    private int tripsOf(McpTestTokens.Connected who) {
        return jdbc.sql("SELECT count(*) FROM trip WHERE owner_id = :id").param("id", who.userId())
                .query(Integer.class).single();
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (:id, :email, :role, now())")
                .param("id", id).param("email", id + "@example.com").param("role", role).update();
        return id;
    }

    private UUID trip(UUID owner, String visibility) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO trip (id, owner_id, slug, title, kind, visibility)
                VALUES (:id, :owner, :slug, 'Viaje', 'JOURNEY', :visibility)""")
                .param("id", id).param("owner", owner).param("slug", "t-" + id).param("visibility", visibility).update();
        return id;
    }

    private UUID stop(int position, String arrivalMode) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start, body,
                    photos, arrival_mode)
                VALUES (:id, :trip, :chapter, :position, :slug, 'Parada', 'Parada', 'ES',
                    'SRID=4326;POINT(2.5 41.5)'::geography, 1, '', '[]'::jsonb, :mode)""")
                .param("id", id).param("trip", trip).param("chapter", chapter).param("position", position)
                .param("slug", "s-" + id).param("mode", arrivalMode).update();
        return id;
    }

    private void photos(UUID stop) {
        jdbc.sql("UPDATE stop SET photos = :photos::jsonb WHERE id = :id").param("id", stop).param("photos", PHOTOS)
                .update();
    }

    private void visibility(String visibility) {
        jdbc.sql("UPDATE trip SET visibility = :visibility WHERE id = :id").param("id", trip)
                .param("visibility", visibility).update();
    }

    private void link(String expiresAt, String revokedAt) {
        jdbc.sql("INSERT INTO share_link (id, trip_id, token_hash, expires_at, revoked_at) VALUES (:id, :trip, :hash, "
                + expiresAt + ", " + revokedAt + ")").param("id", UUID.randomUUID()).param("trip", trip)
                .param("hash", UUID.randomUUID().toString()).update();
    }
}
