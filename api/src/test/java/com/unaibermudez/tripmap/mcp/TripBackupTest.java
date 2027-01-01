package com.unaibermudez.tripmap.mcp;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.McpTestTokens;
import com.unaibermudez.tripmap.mcp.McpClient.Era;
import com.unaibermudez.tripmap.trips.LockWaits;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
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
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.support.TransactionTemplate;

/** La copia de lo que escribió la persona antes de que lo cambie su asistente, y restaurarla (ADR 0011). */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class TripBackupTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private JdbcTemplate template;

    @Autowired
    private TransactionTemplate transactions;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private McpClient client;
    /** Con todos los permisos. */
    private McpTestTokens.Connected ana;
    private UUID trip;
    private UUID chapter;
    private UUID first;
    private UUID second;

    @BeforeEach
    void connect() {
        client = new McpClient(mvc);
        ana = McpTestTokens.connect(jdbc, user("USER"), true, true);
        newTrip();
    }

    // --- Cuándo se guarda ---

    /** Una herramienta nueva hace fallar el test hasta que se dice aquí si cambia el contenido de un viaje. */
    @Test
    void everyToolThatChangesTheContentKeepsWhatThePersonWrote() {
        Map<String, Map<String, Object>> others = new LinkedHashMap<>();
        others.put("list_trips", Map.of());
        others.put("get_trip", Map.of("id", trip));
        others.put("set_visibility", Map.of("id", trip, "version", 0, "visibility", "LINK"));
        others.put("create_share_link", Map.of("id", trip, "expiry", "NEVER"));
        others.put("revoke_share_links", Map.of("id", trip));
        others.put("trash_trip", Map.of("id", trip, "version", 1));
        Set<String> classified = new HashSet<>(others.keySet());
        classified.addAll(edits().keySet());
        // Una solo crea y la otra no toca ningún viaje.
        classified.addAll(Set.of("create_trip", "search_places"));
        assertThat(client.tools(Era.MODERN, ana.token())).containsExactlyInAnyOrderElementsOf(classified);

        others.forEach((tool, arguments) -> {
            assertThat(call(tool, arguments).error()).as(tool).isFalse();
            assertThat(copiedTitle()).as(tool).isNull();
            assertThat(byAssistant(trip)).as(tool).isFalse();
        });
        for (String tool : edits().keySet()) {
            newTrip();
            assertThat(call(tool, edits().get(tool)).error()).as(tool).isFalse();
            assertThat(copiedTitle()).as(tool).isEqualTo("Viaje");
            assertThat(copiedBody()).as(tool).isEqualTo("Mi relato");
            assertThat(byAssistant(trip)).as(tool).isTrue();
        }
    }

    @Test
    void whatTheAssistantCreatesIsItsOwn() {
        trip = UUID.fromString(call("create_trip", Map.of("title", "Suyo")).json().get("id").asString());
        assertThat(byAssistant(trip)).isTrue();
        rename("Otro");
        assertThat(copiedTitle()).isNull();

        // Hasta que la persona lo toca.
        personRenames("De la persona");
        assertThat(byAssistant(trip)).isFalse();
        rename("Otro más");
        assertThat(copiedTitle()).isEqualTo("De la persona");
    }

    @Test
    void aRejectedEditKeepsNothing() {
        assertThat(call("update_trip", edit(Map.of("title", ""))).error()).isTrue();
        assertThat(copiedTitle()).isNull();
        assertThat(byAssistant(trip)).isFalse();
    }

    @Test
    void twoEditsInARowKeepTheFirstCopy() {
        rename("Uno");
        rename("Dos");
        assertThat(copiedTitle()).isEqualTo("Viaje");
    }

    @ParameterizedTest
    @ValueSource(strings = {"datos", "ruta"})
    void aTouchUpDoesNotLoseTheGoodCopyForSevenDays(String how) {
        rename("Estropeado");
        if (how.equals("datos")) {
            personRenames("Retocado");
        } else {
            String route = itinerary();
            assertThat(mvc.put().uri("/api/v1/trips/" + trip + "/itinerary").header(HttpHeaders.AUTHORIZATION, bearer())
                    .header(HttpHeaders.IF_MATCH, etag()).contentType(MediaType.APPLICATION_JSON).content(route))
                    .hasStatus(HttpStatus.OK);
        }
        assertThat(byAssistant(trip)).isFalse();
        age("6 days 23 hours");
        rename("Otra vez");
        assertThat(copiedTitle()).isEqualTo("Viaje");

        personRenames("De la persona");
        age("1 hour 1 minute");
        rename("Y otra");
        assertThat(copiedTitle()).isEqualTo("De la persona");
    }

    /** Pasados los 7 días tampoco se sustituye si lo último es del asistente. */
    @Test
    void anOldCopyIsNotReplacedByWhatTheAssistantWrote() {
        rename("Estropeado");
        age("8 days");
        // Cambiar quién lo ve no es escribirlo, ni repetir el mismo título.
        personPatches("{\"visibility\": \"PUBLIC\"}");
        personPatches("{\"title\": \"Estropeado\"}");
        assertThat(byAssistant(trip)).isTrue();
        rename("Más");
        assertThat(copiedTitle()).isEqualTo("Viaje");
    }

    // --- Restaurar ---

    @Test
    void restoringSwapsAndDoingItAgainUndoesIt() {
        jdbc.sql("UPDATE trip SET description = 'Mi texto', start_date = '2026-04-28' WHERE id = :id")
                .param("id", trip).update();
        String route = itinerary();
        assertThat(savedAt(restoreInfo())).isNull();
        Map<String, Object> changes = new HashMap<>(edit(Map.of("title", "Estropeado")));
        changes.put("description", null);
        changes.put("startDate", "2030-01-01");
        call("update_trip", changes).json();
        // La segunda parada desaparece, y con ella su fila.
        call("replace_itinerary", edit(Map.of("chapters", chapters(stopInput(first, null))))).json();
        String broken = itinerary();
        assertThat(Instant.parse(savedAt(restoreInfo()))).isBeforeOrEqualTo(Instant.now().plusSeconds(60));

        MvcTestResult restored = restore(etag());
        assertThat(restored).hasStatus(HttpStatus.OK).bodyJson().extractingPath("$.omittedPhotos").isEqualTo(0);
        assertThat(restored.getResponse().getHeader(HttpHeaders.ETAG)).isEqualTo(etag());
        assertThat(metadata()).containsEntry("title", "Viaje").containsEntry("description", "Mi texto")
                .containsEntry("start", "2026-04-28");
        assertThat(itinerary()).isEqualTo(route);
        assertThat(byAssistant(trip)).isFalse();

        assertThat(restore(etag())).hasStatus(HttpStatus.OK);
        assertThat(metadata()).containsEntry("title", "Estropeado").containsEntry("description", null)
                .containsEntry("start", "2030-01-01");
        assertThat(itinerary()).isEqualTo(broken);

        // La que queda tras restaurar no está protegida.
        rename("Una más");
        assertThat(copiedTitle()).isEqualTo("Estropeado");
    }

    @Test
    void restoringDoesNotUndoAWithdrawal() {
        rename("Del asistente");
        jdbc.sql("UPDATE trip SET withdrawn_at = now() WHERE id = :id").param("id", trip).update();

        assertThat(restore(etag())).hasStatus(HttpStatus.OK);

        McpClient.Answer answer = call("set_visibility", Map.of("id", trip, "version", version(), "visibility", "LINK"));
        assertThat(answer.error()).isTrue();
        assertThat(answer.text()).startsWith("Un administrador ha retirado este viaje");
    }

    @Test
    void photosThatNoLongerExistAreLeftOut() {
        UUID kept = photo();
        UUID deleted = photo();
        jdbc.sql("UPDATE stop SET photos = :photos::jsonb WHERE id = :id").param("id", second)
                .param("photos", "[" + photoDoc("/media/" + kept + "/large") + ","
                        + photoDoc("/media/" + deleted + "/large") + "," + photoDoc("https://example.com/a.jpg") + "]")
                .update();
        rename("Estropeado");
        // La persona quita la parada en la web y el barrido borra una de sus fotos.
        jdbc.sql("DELETE FROM stop WHERE id = :id").param("id", second).update();
        jdbc.sql("DELETE FROM photo WHERE id = :id").param("id", deleted).update();

        // También para un administrador, que puede colocar fotos sin fila.
        assertThat(restore(etag(), bearer(user("ADMIN"), "ADMIN")))
                .hasStatus(HttpStatus.OK).bodyJson().extractingPath("$.omittedPhotos").isEqualTo(1);
        assertThat(jdbc.sql("SELECT photos::text FROM stop WHERE id = :id").param("id", second).query(String.class)
                .single()).contains(kept.toString(), "https://example.com/a.jpg").doesNotContain(deleted.toString());
    }

    /** Existe, pero es de otra persona y está en un viaje suyo: ya no se puede volver a colocar. */
    @Test
    void photosThatCanNoLongerBePlacedAreLeftOut() {
        UUID mine = trip;
        UUID withPhotos = second;
        UUID kept = photo();
        newTrip();
        UUID owner = user("USER");
        jdbc.sql("UPDATE trip SET owner_id = :owner WHERE id = :id").param("owner", owner).param("id", trip).update();
        UUID foreign = photo(owner);
        trip = mine;
        jdbc.sql("UPDATE stop SET photos = :photos::jsonb WHERE id = :id").param("id", withPhotos)
                .param("photos", "[" + photoDoc("/media/" + foreign + "/large") + ","
                        + photoDoc("/media/" + kept + "/large") + "]").update();
        rename("Estropeado");
        // Al quitar la parada, la foto deja de estar en este viaje.
        jdbc.sql("DELETE FROM stop WHERE id = :id").param("id", withPhotos).update();

        assertThat(restore(etag())).hasStatus(HttpStatus.OK).bodyJson().extractingPath("$.omittedPhotos").isEqualTo(1);
        assertThat(metadata()).containsEntry("title", "Viaje");
        assertThat(jdbc.sql("SELECT photos::text FROM stop WHERE id = :id").param("id", withPhotos)
                .query(String.class).single()).contains(kept.toString()).doesNotContain(foreign.toString());
        assertThat(jdbc.sql("SELECT count(*) FROM photo WHERE id = :id").param("id", foreign).query(Integer.class)
                .single()).isEqualTo(1);
    }

    @Test
    void aTripWithoutRouteComesBackEmpty() {
        jdbc.sql("DELETE FROM chapter WHERE trip_id = :id").param("id", trip).update();
        Map<String, Object> newStop = stopInput(null, null);
        call("replace_itinerary", edit(Map.of("chapters",
                List.of(Map.of("title", "Uno", "color", "#112233", "stops", List.of(newStop)))))).json();
        assertThat(restore(etag())).hasStatus(HttpStatus.OK);
        assertThat(JsonPath.<List<?>>read(itinerary(), "$.chapters")).isEmpty();
    }

    @Test
    void aStopWhoseIdIsNowOfAnotherTripGetsANewOne() {
        rename("Estropeado");
        UUID mine = trip;
        UUID taken = second;
        jdbc.sql("DELETE FROM stop WHERE id = :id").param("id", taken).update();
        newTrip();
        jdbc.sql("UPDATE stop SET id = :taken WHERE id = :id").param("taken", taken).param("id", second).update();
        UUID other = trip;
        trip = mine;

        assertThat(restore(etag())).hasStatus(HttpStatus.OK);
        assertThat(jdbc.sql("SELECT count(*) FROM stop WHERE trip_id = :id").param("id", mine).query(Integer.class)
                .single()).isEqualTo(2);
        assertThat(jdbc.sql("SELECT trip_id FROM stop WHERE id = :id").param("id", taken).query(UUID.class).single())
                .isEqualTo(other);
    }

    @Test
    void onlyWhoCanEditSeesItAndRestoresIt() {
        rename("Estropeado");
        String other = bearer(user("USER"), "USER");
        assertThat(info(other)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(restore(etag(), other)).hasStatus(HttpStatus.NOT_FOUND);
        personPatches("{\"visibility\": \"PUBLIC\"}");
        assertThat(info(other)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(restore(etag(), other)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(metadata()).containsEntry("title", "Estropeado");

        assertThat(restore(null, bearer())).hasStatus(HttpStatus.PRECONDITION_REQUIRED);
        assertThat(restore("\"0\"", bearer())).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(copiedTitle()).isEqualTo("Viaje");
        assertThat(restore(etag(), bearer(user("ADMIN"), "ADMIN"))).hasStatus(HttpStatus.OK);
        // Sigue como estaba para los demás.
        assertThat(jdbc.sql("SELECT visibility FROM trip WHERE id = :id").param("id", trip).query(String.class)
                .single()).isEqualTo("PUBLIC");
    }

    @Test
    void anExpiredCopyIsNotOffered() {
        rename("Estropeado");
        age("30 days 1 minute");
        assertThat(savedAt(restoreInfo())).isNull();
        assertThat(restore(etag())).hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.type")
                .isEqualTo("urn:tripmap:problem:backup-not-found");
    }

    @Test
    void theTrashKeepsItButItHasToBeRecoveredFirst() {
        rename("Estropeado");
        call("trash_trip", edit(Map.of())).json();
        assertThat(info(bearer())).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(restore(etag())).hasStatus(HttpStatus.NOT_FOUND);

        assertThat(mvc.post().uri("/api/v1/trips/trash/" + trip + "/restore")
                .header(HttpHeaders.AUTHORIZATION, bearer())).hasStatus(HttpStatus.OK);
        assertThat(restore(etag())).hasStatus(HttpStatus.OK);
        assertThat(metadata()).containsEntry("title", "Viaje");
    }

    // --- A la vez ---

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void restoringWhileTheAssistantEditsOnlyOneOfTheTwoIsSaved(boolean restoreFirst) throws Exception {
        rename("Estropeado");
        String etag = etag();
        Map<String, Object> edit = edit(Map.of("title", "Otro"));
        var answer = new CompletableFuture<McpClient.Answer>();
        var web = new CompletableFuture<Integer>();
        Runnable assistant = () -> answer.completeAsync(() -> call("update_trip", edit));
        Runnable person = () -> web.completeAsync(() -> restore(etag).getResponse().getStatus());
        List<CompletableFuture<?>> both = restoreFirst ? List.of(web, answer) : List.of(answer, web);

        transactions.executeWithoutResult(status -> {
            template.queryForList("SELECT id FROM trip WHERE id = ? FOR UPDATE", trip);
            (restoreFirst ? person : assistant).run();
            LockWaits.untilDoneOrWaiting(template, both.getFirst(), 1);
            (restoreFirst ? assistant : person).run();
            LockWaits.untilDoneOrWaiting(template, both.getLast(), 2);
            assertThat(both).noneMatch(CompletableFuture::isDone);
        });

        assertThat(web.get(20, TimeUnit.SECONDS)).isEqualTo(restoreFirst ? 200 : 412);
        assertThat(answer.get(20, TimeUnit.SECONDS).error()).isEqualTo(restoreFirst);
        assertThat(metadata()).containsEntry("title", restoreFirst ? "Viaje" : "Otro");
        assertThat(copiedTitle()).isEqualTo(restoreFirst ? "Estropeado" : "Viaje");
        assertThat(byAssistant(trip)).isEqualTo(!restoreFirst);
    }

    /** Borrar una cuenta bloquea su fila y después sus viajes: al revés se interbloquearían. */
    @Test
    void theAccountIsLockedBeforeTheTrip() throws Exception {
        rename("Estropeado");
        String etag = etag();
        var web = new CompletableFuture<Integer>();
        transactions.executeWithoutResult(status -> {
            template.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", ana.userId());
            web.completeAsync(() -> restore(etag).getResponse().getStatus());
            LockWaits.untilDoneOrWaiting(template, web, 1);
            assertThat(web).isNotDone();
            template.queryForList("SELECT id FROM trip WHERE id = ? FOR UPDATE NOWAIT", trip);
            template.update("DELETE FROM app_user WHERE id = ?", ana.userId());
        });
        assertThat(web.get(20, TimeUnit.SECONDS)).isEqualTo(404);
        assertThat(copiedTitle()).isNull();
    }

    // --- Ayudas ---

    /** Una edición válida con cada herramienta que cambia el contenido de un viaje. */
    private Map<String, Map<String, Object>> edits() {
        Map<String, Map<String, Object>> edits = new LinkedHashMap<>();
        edits.put("update_trip", edit(Map.of("title", "Otro")));
        edits.put("replace_itinerary", edit(Map.of("chapters", chapters(stopInput(first, null)))));
        edits.put("update_stop", edit(Map.of("stop", second, "changes", Map.of("body", "Nuevo"))));
        return edits;
    }

    private Map<String, Object> edit(Map<String, Object> arguments) {
        Map<String, Object> sent = new HashMap<>(arguments);
        sent.put("id", trip);
        sent.put("version", version());
        return sent;
    }

    private List<Object> chapters(Map<String, Object> stop) {
        return List.of(Map.of("id", chapter, "title", "Capítulo", "color", "#112233", "stops", List.of(stop)));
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
        return client.call(Era.MODERN, ana.token(), tool, arguments);
    }

    /** El asistente. */
    private void rename(String title) {
        call("update_trip", edit(Map.of("title", title))).json();
    }

    private void personRenames(String title) {
        personPatches("{\"title\": \"" + title + "\"}");
    }

    private void personPatches(String patch) {
        assertThat(mvc.patch().uri("/api/v1/trips/" + trip).header(HttpHeaders.AUTHORIZATION, bearer())
                .header(HttpHeaders.IF_MATCH, etag()).contentType(MediaType.APPLICATION_JSON).content(patch))
                .hasStatus(HttpStatus.OK);
    }

    private MvcTestResult restore(String etag) {
        return restore(etag, bearer());
    }

    private MvcTestResult restore(String etag, String bearer) {
        var request = mvc.post().uri("/api/v1/trips/" + trip + "/backup/restore")
                .header(HttpHeaders.AUTHORIZATION, bearer);
        return (etag == null ? request : request.header(HttpHeaders.IF_MATCH, etag)).exchange();
    }

    private MvcTestResult info(String bearer) {
        return mvc.get().uri("/api/v1/trips/" + trip + "/backup").header(HttpHeaders.AUTHORIZATION, bearer).exchange();
    }

    private String restoreInfo() {
        return body(info(bearer()));
    }

    private static String savedAt(String info) {
        return JsonPath.read(info, "$.savedAt");
    }

    private String itinerary() {
        return body(mvc.get().uri("/api/v1/trips/" + trip + "/itinerary").header(HttpHeaders.AUTHORIZATION, bearer())
                .exchange());
    }

    private static String body(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.OK);
        return new String(result.getResponse().getContentAsByteArray(), java.nio.charset.StandardCharsets.UTF_8);
    }

    private long version() {
        return jdbc.sql("SELECT version FROM trip WHERE id = :id").param("id", trip).query(Long.class).single();
    }

    private String etag() {
        return "\"" + version() + "\"";
    }

    private Map<String, Object> metadata() {
        return jdbc.sql("SELECT title, description, start_date::text AS start FROM trip WHERE id = :id")
                .param("id", trip).query().singleRow();
    }

    private boolean byAssistant(UUID id) {
        return jdbc.sql("SELECT last_written_by_assistant FROM trip WHERE id = :id").param("id", id)
                .query(Boolean.class).single();
    }

    /** Nulo si no hay copia. */
    private String copiedTitle() {
        return jdbc.sql("SELECT title FROM itinerary_backup WHERE trip_id = :id").param("id", trip)
                .query(String.class).optional().orElse(null);
    }

    private String copiedBody() {
        return jdbc.sql("SELECT itinerary #>> '{chapters,0,stops,1,body}' FROM itinerary_backup WHERE trip_id = :id")
                .param("id", trip).query(String.class).single();
    }

    /** Como si la copia se hubiera guardado antes. */
    private void age(String interval) {
        jdbc.sql("""
                UPDATE itinerary_backup SET saved_at = saved_at - :by::interval,
                    protected_until = protected_until - :by::interval WHERE trip_id = :id""")
                .param("by", interval).param("id", trip).update();
    }

    private String bearer() {
        return bearer(ana.userId(), "USER");
    }

    private String bearer(UUID user, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(user.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), claims)).getTokenValue();
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (:id, :email, :role, now())")
                .param("id", id).param("email", id + "@example.com").param("role", role).update();
        return id;
    }

    /** Un viaje de la persona, con un capítulo y dos paradas. */
    private void newTrip() {
        trip = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO trip (id, owner_id, slug, title, kind, visibility)
                VALUES (:id, :owner, :slug, 'Viaje', 'JOURNEY', 'PRIVATE')""")
                .param("id", trip).param("owner", ana.userId()).param("slug", "t-" + trip).update();
        chapter = UUID.randomUUID();
        jdbc.sql("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (:id, :trip, 0, 'Capítulo', '#112233')")
                .param("id", chapter).param("trip", trip).update();
        first = stop(0, null);
        second = stop(1, "CAR");
    }

    private UUID stop(int position, String arrivalMode) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start, body,
                    photos, arrival_mode)
                VALUES (:id, :trip, :chapter, :position, :slug, 'Parada', 'Parada', 'ES',
                    'SRID=4326;POINT(2.5 41.5)'::geography, 1, 'Mi relato', '[]'::jsonb, :mode)""")
                .param("id", id).param("trip", trip).param("chapter", chapter).param("position", position)
                .param("slug", "s-" + id).param("mode", arrivalMode).update();
        return id;
    }

    private UUID photo() {
        return photo(ana.userId());
    }

    private UUID photo(UUID owner) {
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO photo (id, trip_id, owner_id, width, height, bytes) VALUES (:id, :trip, :owner, 10, 10, 1)")
                .param("id", id).param("trip", trip).param("owner", owner).update();
        return id;
    }

    private static String photoDoc(String src) {
        return "{\"src\": \"" + src + "\", \"width\": 1600, \"height\": 900}";
    }
}
