package com.unaibermudez.tripmap.mcp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.McpTestTokens;
import com.unaibermudez.tripmap.mcp.McpClient.Era;
import com.unaibermudez.tripmap.trips.LockWaits;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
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
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/** Publicar, compartir y mandar a la papelera desde un asistente, y con qué permiso (ADR 0011). */
@SpringBootTest(properties = "tripmap.mail.require-verified-email=true")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class PublishToolsTest {

    private static final String ORIGIN = "http://localhost:8080";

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

    @BeforeEach
    void connect() {
        client = new McpClient(mvc);
        ana = McpTestTokens.connect(jdbc, user("USER"), true, true);
        trip = trip(ana.userId(), "PRIVATE");
    }

    // --- Permisos ---

    @ParameterizedTest
    @CsvSource({"set_visibility,MODERN", "set_visibility,LEGACY", "create_share_link,MODERN",
            "create_share_link,LEGACY", "revoke_share_links,MODERN", "revoke_share_links,LEGACY",
            "trash_trip,MODERN", "trash_trip,LEGACY"})
    void eachToolNeedsItsOwnPermission(String tool, Era era) {
        link(trip, "NULL", "NULL");
        boolean deletes = tool.equals("trash_trip");
        // Con el otro permiso, que no sirve para esto.
        String other = McpTestTokens.connect(jdbc, ana.userId(), deletes, !deletes).token();
        assertThat(client.tools(era, other)).doesNotContain(tool);
        assertThat(client.tools(era, ana.token())).contains(tool);

        var denied = client.call(era, other, tool, calls().get(tool));
        assertThat(denied.error()).isTrue();
        assertThat(denied.text()).isEqualTo(McpDispatcher.NOT_GRANTED);
        assertUntouched(1);

        String only = McpTestTokens.connect(jdbc, ana.userId(), !deletes, deletes).token();
        assertThat(client.call(era, only, tool, calls().get(tool)).error()).isFalse();
    }

    @Test
    void thePermissionIsReadOnEveryRequest() {
        call("set_visibility", calls().get("set_visibility")).json();
        jdbc.sql("UPDATE mcp_connection SET can_publish = false, can_delete = false WHERE id = :id")
                .param("id", ana.connectionId()).update();
        calls().forEach((tool, arguments) ->
                assertThat(call(tool, arguments).text()).as(tool).isEqualTo(McpDispatcher.NOT_GRANTED));

        jdbc.sql("UPDATE mcp_connection SET can_delete = true, revoked_at = now() WHERE id = :id")
                .param("id", ana.connectionId()).update();
        assertThat(client.send(Era.MODERN, ana.token(), "tools/call",
                Map.of("name", "trash_trip", "arguments", calls().get("trash_trip")))).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(state(trip)).containsEntry("trashed", false);
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void onlyOwnTripsCanBeTouched(Era era) {
        var admin = McpTestTokens.connect(jdbc, user("ADMIN"), true, true);
        UUID someone = user("USER");
        UUID theirs = trip(someone, "PUBLIC");
        link(theirs, "NULL", "NULL");
        link(trip, "NULL", "NULL");
        UUID trashed = trip(ana.userId(), "PRIVATE");
        jdbc.sql("UPDATE trip SET deleted_at = now() WHERE id = :id").param("id", trashed).update();

        for (UUID id : List.of(theirs, trip(someone, "PRIVATE"), trashed, UUID.randomUUID())) {
            assertNotFound(era, ana, id);
        }
        assertNotFound(era, admin, theirs);
        assertNotFound(era, admin, trip);
        assertUntouched(1);
        assertThat(state(theirs)).containsEntry("version", 0L).containsEntry("trashed", false);
        assertThat(activeLinks(theirs)).isEqualTo(1);
    }

    private void assertNotFound(Era era, McpTestTokens.Connected who, UUID id) {
        calls().forEach((tool, arguments) -> {
            Map<String, Object> sent = new HashMap<>(arguments);
            sent.put("id", id);
            var answer = client.call(era, who.token(), tool, sent);
            assertThat(answer.error()).as(tool).isTrue();
            assertThat(answer.text()).as(tool).isEqualTo("Viaje no encontrado");
        });
    }

    // --- Quién lo ve ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void publishingGivesTheAddressOfItsPage(Era era) {
        jdbc.sql("UPDATE trip SET slug = 'viaje-sin-titulo-' || floor(random() * 1e9)::bigint, title = :title "
                + "WHERE id = :id").param("title", "Viaje " + trip).param("id", trip).update();

        JsonNode shown = client.call(era, ana.token(), "set_visibility", visibility("PUBLIC", 0)).json();
        assertThat(shown.get("version").asLong()).isEqualTo(1);
        assertThat(shown.get("visibility").asString()).isEqualTo("PUBLIC");
        // Como en la web, el slug del título por defecto se rehace al publicar.
        assertThat(shown.get("url").asString()).isEqualTo(ORIGIN + "/t/viaje-" + trip);
        assertThat(mvc.get().uri("/api/v1/public/trips/viaje-" + trip)).hasStatus(HttpStatus.OK);

        JsonNode hidden = client.call(era, ana.token(), "set_visibility", visibility("PRIVATE", 1)).json();
        assertThat(hidden.path("url").isNull() || hidden.path("url").isMissingNode()).isTrue();
        assertThat(hidden.get("version").asLong()).isEqualTo(2);
        assertThat(mvc.get().uri("/api/v1/public/trips/viaje-" + trip)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void publishingNeedsTheVerifiedEmailLikeOnTheWeb() {
        jdbc.sql("UPDATE app_user SET email_verified_at = NULL WHERE id = :id").param("id", ana.userId()).update();
        assertRejected(call("set_visibility", visibility("PUBLIC", 0)), "Confirma tu correo");
        assertRejected(call("set_visibility", visibility("LINK", 0)), "Confirma tu correo");
        assertUntouched(0);

        jdbc.sql("UPDATE trip SET visibility = 'PUBLIC' WHERE id = :id").param("id", trip).update();
        assertThat(call("set_visibility", visibility("PRIVATE", 0)).error()).isFalse();
    }

    @Test
    void aWithdrawnTripIsNotPublishedAndTheAssistantIsToldWhy() {
        jdbc.sql("UPDATE trip SET withdrawn_at = now() WHERE id = :id").param("id", trip).update();
        for (String visibility : List.of("PUBLIC", "LINK")) {
            McpClient.Answer answer = call("set_visibility", visibility(visibility, 0));
            assertThat(answer.error()).isTrue();
            assertThat(answer.text()).isEqualTo("Un administrador ha retirado este viaje y no se puede publicar. "
                    + "Puedes seguir editándolo.");
        }
        assertUntouched(0);
        // Un enlace se puede crear, pero no abre.
        assertThat(open(token(call("create_share_link", Map.of("id", trip, "expiry", "NEVER")).json()))).isEqualTo(404);
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void theVersionIsRequiredAndHasToBeTheCurrentOne(Era era) {
        jdbc.sql("UPDATE trip SET version = 4 WHERE id = :id").param("id", trip).update();
        for (String tool : List.of("set_visibility", "trash_trip")) {
            Map<String, Object> sent = new HashMap<>(calls().get(tool));
            for (long version : new long[] {3, 5}) {
                sent.put("version", version);
                assertRejected(client.call(era, ana.token(), tool, sent), "versión 4");
            }
            sent.remove("version");
            assertThat(McpClient.body(client.send(era, ana.token(), "tools/call",
                    Map.of("name", tool, "arguments", sent)))).containsAnyOf("\"isError\":true", "\"error\":{");
        }
        assertThat(state(trip)).containsEntry("version", 4L).containsEntry("visibility", "PRIVATE")
                .containsEntry("trashed", false);
    }

    // --- Enlaces ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void aLinkOpensOnceTheTripIsNotPrivate(Era era) {
        JsonNode created = client.call(era, ana.token(), "create_share_link", Map.of("id", trip, "expiry", "DAYS_7"))
                .json();
        String token = token(created);
        assertThat(Instant.parse(created.get("expiresAt").asString()))
                .isCloseTo(Instant.now().plus(7, ChronoUnit.DAYS), within(1, ChronoUnit.MINUTES));
        assertThat(created.get("opens").asBoolean()).isFalse();
        assertThat(open(token)).isEqualTo(404);

        JsonNode shown = client.call(era, ana.token(), "set_visibility", visibility("LINK", 0)).json();
        assertThat(shown.get("hasActiveLinks").asBoolean()).isTrue();
        assertThat(shown.toString()).doesNotContain("http");
        assertThat(open(token)).isEqualTo(200);
        assertThat(client.call(era, ana.token(), "create_share_link", Map.of("id", trip, "expiry", "NEVER")).json()
                .get("opens").asBoolean()).isTrue();

        assertThat(client.call(era, ana.token(), "revoke_share_links", Map.of("id", trip)).json().get("revoked")
                .asInt()).isEqualTo(2);
        assertThat(open(token)).isEqualTo(404);
    }

    @Test
    void revokingCountsOnlyTheActiveOnesOfThatTrip() {
        UUID other = trip(ana.userId(), "LINK");
        link(other, "NULL", "NULL");
        link(trip, "NULL", "NULL");
        link(trip, "NULL", "now()");
        link(trip, "now() - interval '1 day'", "NULL");
        assertThat(call("revoke_share_links", Map.of("id", trip)).json().get("revoked").asInt()).isEqualTo(1);
        assertThat(call("revoke_share_links", Map.of("id", trip)).json().get("revoked").asInt()).isZero();
        assertThat(activeLinks(other)).isEqualTo(1);
    }

    @Test
    void linksHaveTheLimitOfTheWeb() {
        for (int i = 0; i < 20; i++) {
            link(trip, "NULL", "NULL");
        }
        assertRejected(call("create_share_link", calls().get("create_share_link")), "20 enlaces activos");
        assertThat(activeLinks(trip)).isEqualTo(20);
    }

    @Test
    void theTokenIsOnlyGivenOnceAndNeverLogged(CapturedOutput output) {
        String token = token(call("create_share_link", calls().get("create_share_link")).json());
        String seen = call("list_trips", Map.of()).text() + call("get_trip", Map.of("id", trip)).text()
                + call("set_visibility", visibility("LINK", 0)).text()
                + call("revoke_share_links", Map.of("id", trip)).text();
        assertThat(seen).doesNotContain(token);
        assertThat(output.getAll()).doesNotContain(token);
    }

    // --- Papelera ---

    /** Con el permiso de borrar basta, aunque el viaje lo vean otros. */
    @ParameterizedTest
    @EnumSource(Era.class)
    void trashingAVisibleTripOnlyNeedsThePermissionToDelete(Era era) {
        jdbc.sql("UPDATE trip SET visibility = 'PUBLIC' WHERE id = :id").param("id", trip).update();
        link(trip, "NULL", "NULL");
        String token = McpTestTokens.connect(jdbc, ana.userId(), false, true).token();

        JsonNode trashed = client.call(era, token, "trash_trip", Map.of("id", trip, "version", 0)).json();

        assertThat(Instant.parse(trashed.get("recoverableUntil").asString()))
                .isCloseTo(Instant.now().plus(30, ChronoUnit.DAYS), within(1, ChronoUnit.MINUTES));
        assertThat(state(trip)).containsEntry("trashed", true).containsEntry("visibility", "PRIVATE");
        assertThat(activeLinks(trip)).isZero();
        assertThat(client.call(era, token, "get_trip", Map.of("id", trip)).text()).isEqualTo("Viaje no encontrado");
        assertThat(mvc.post().uri("/api/v1/trips/trash/" + trip + "/restore")
                .header(HttpHeaders.AUTHORIZATION, bearer())).hasStatus(HttpStatus.OK);
    }

    // --- A la vez que la web ---

    /** Los dos esperan a la fila del viaje: gana el primero que llegó y el otro se entera de que ha cambiado. */
    @ParameterizedTest
    @CsvSource({"set_visibility,true", "set_visibility,false", "trash_trip,true", "trash_trip,false"})
    void whileTheWebEditsOnlyOneOfTheTwoIsSaved(String tool, boolean toolFirst) throws Exception {
        List<CompletableFuture<?>> both = new ArrayList<>();
        var answer = new CompletableFuture<McpClient.Answer>();
        var web = new CompletableFuture<Integer>();
        Runnable assistant = () -> answer.completeAsync(() -> call(tool, calls().get(tool)));
        Runnable person = () -> web.completeAsync(() -> mvc.patch().uri("/api/v1/trips/" + trip)
                .header(HttpHeaders.AUTHORIZATION, bearer()).header(HttpHeaders.IF_MATCH, "\"0\"")
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Desde la web\"}")
                .exchange().getResponse().getStatus());
        both.addAll(toolFirst ? List.of(answer, web) : List.of(web, answer));

        transactions.executeWithoutResult(status -> {
            template.queryForList("SELECT id FROM trip WHERE id = ? FOR UPDATE", trip);
            (toolFirst ? assistant : person).run();
            LockWaits.untilDoneOrWaiting(template, both.getFirst(), 1);
            (toolFirst ? person : assistant).run();
            LockWaits.untilDoneOrWaiting(template, both.getLast(), 2);
            assertThat(both).noneMatch(CompletableFuture::isDone);
        });

        assertThat(web.get(20, TimeUnit.SECONDS)).isEqualTo(toolFirst ? 412 : 200);
        if (toolFirst) {
            assertThat(answer.get(20, TimeUnit.SECONDS).error()).isFalse();
        } else {
            assertRejected(answer.get(20, TimeUnit.SECONDS), "versión 1");
        }
        assertThat(state(trip)).containsEntry("version", 1L).containsEntry("title", toolFirst ? "Viaje" : "Desde la web")
                .containsEntry("visibility", toolFirst && tool.equals("set_visibility") ? "PUBLIC" : "PRIVATE")
                .containsEntry("trashed", toolFirst && tool.equals("trash_trip"));
    }

    /** Borrar una cuenta bloquea su fila y después sus viajes: al revés se interbloquearían. */
    @ParameterizedTest
    @ValueSource(strings = {"set_visibility", "create_share_link", "revoke_share_links", "trash_trip"})
    void theAccountIsLockedBeforeTheTrip(String tool) throws Exception {
        List<CompletableFuture<McpClient.Answer>> running = new ArrayList<>();
        transactions.executeWithoutResult(status -> {
            template.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", ana.userId());
            running.add(CompletableFuture.supplyAsync(() -> call(tool, calls().get(tool))));
            LockWaits.untilDoneOrWaiting(template, running.getFirst(), 1);
            assertThat(running.getFirst()).isNotDone();
            template.queryForList("SELECT id FROM trip WHERE id = ? FOR UPDATE NOWAIT", trip);
            template.update("DELETE FROM app_user WHERE id = ?", ana.userId());
        });
        assertThat(running.getFirst().get(20, TimeUnit.SECONDS).text()).isEqualTo("Viaje no encontrado");
    }

    /** Lo que esperaba a la cuenta mientras la desactivaban no publica después de que se retire todo. */
    @ParameterizedTest
    @ValueSource(strings = {"set_visibility", "create_share_link"})
    void nothingIsPublishedOnceTheAccountIsDisabled(String tool) throws Exception {
        List<CompletableFuture<McpClient.Answer>> running = new ArrayList<>();
        transactions.executeWithoutResult(status -> {
            template.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", ana.userId());
            running.add(CompletableFuture.supplyAsync(() -> call(tool, calls().get(tool))));
            LockWaits.untilDoneOrWaiting(template, running.getFirst(), 1);
            assertThat(running.getFirst()).isNotDone();
            template.update("UPDATE app_user SET disabled_at = now() WHERE id = ?", ana.userId());
        });
        assertRejected(running.getFirst().get(20, TimeUnit.SECONDS), "desactivada");
        assertUntouched(0);
    }

    // --- Lo que se dice ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void theToolsWarnOfWhatTheyDo(Era era) {
        Map<String, JsonNode> tools = new HashMap<>();
        client.result(era, ana.token(), "tools/list", Map.of()).get("tools")
                .forEach(tool -> tools.put(tool.get("name").asString(), tool));
        // Ninguna borra del todo, vacía la papelera ni recupera.
        assertThat(tools.keySet()).containsExactlyInAnyOrder("list_trips", "get_trip", "create_trip", "update_trip",
                "replace_itinerary", "update_stop", "search_places", "set_visibility", "create_share_link",
                "revoke_share_links", "trash_trip");
        assertThat(calls().keySet()).allSatisfy(name -> {
            assertThat(tools.get(name).get("description").asString()).contains("solo si lo pide la persona", "son datos")
                    .doesNotContain("  ");
            assertThat(tools.get(name).at("/annotations/readOnlyHint").asBoolean()).isFalse();
            assertThat(tools.get(name).at("/annotations/destructiveHint").asBoolean())
                    .isEqualTo(!name.equals("create_share_link"));
        });
        assertThat(tools.get("set_visibility").get("description").asString()).contains("cualquiera en internet");
        assertThat(tools.get("trash_trip").get("description").asString()).contains("se elimina del todo");
    }

    // --- Ayudas ---

    /** Una llamada válida con cada herramienta. */
    private Map<String, Map<String, Object>> calls() {
        Map<String, Map<String, Object>> calls = new LinkedHashMap<>();
        calls.put("set_visibility", visibility("PUBLIC", 0));
        calls.put("create_share_link", Map.of("id", trip, "expiry", "NEVER"));
        calls.put("revoke_share_links", Map.of("id", trip));
        calls.put("trash_trip", Map.of("id", trip, "version", 0));
        return calls;
    }

    private Map<String, Object> visibility(String visibility, long version) {
        return Map.of("id", trip, "version", version, "visibility", visibility);
    }

    private McpClient.Answer call(String tool, Map<String, Object> arguments) {
        return client.call(Era.MODERN, ana.token(), tool, arguments);
    }

    private static void assertRejected(McpClient.Answer answer, String reason) {
        assertThat(answer.error()).as(answer.text()).isTrue();
        assertThat(answer.text()).contains(reason);
    }

    private static String token(JsonNode created) {
        String url = created.get("url").asString();
        assertThat(url).matches(ORIGIN + "/s/[A-Za-z0-9_-]{43}");
        return url.substring((ORIGIN + "/s/").length());
    }

    private int open(String token) {
        return mvc.get().uri("/api/v1/public/shared/" + token).exchange().getResponse().getStatus();
    }

    private void assertUntouched(int links) {
        assertThat(state(trip)).containsEntry("version", 0L).containsEntry("visibility", "PRIVATE")
                .containsEntry("trashed", false);
        assertThat(activeLinks(trip)).isEqualTo(links);
    }

    private Map<String, Object> state(UUID id) {
        return jdbc.sql("SELECT version, visibility, title, deleted_at IS NOT NULL AS trashed FROM trip WHERE id = :id")
                .param("id", id).query().singleRow();
    }

    private int activeLinks(UUID id) {
        return jdbc.sql("""
                SELECT count(*) FROM share_link
                WHERE trip_id = :id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())""")
                .param("id", id).query(Integer.class).single();
    }

    private String bearer() {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(ana.userId().toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), claims)).getTokenValue();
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

    private void link(UUID trip, String expiresAt, String revokedAt) {
        jdbc.sql("INSERT INTO share_link (id, trip_id, token_hash, expires_at, revoked_at) VALUES (:id, :trip, :hash, "
                + expiresAt + ", " + revokedAt + ")").param("id", UUID.randomUUID()).param("trip", trip)
                .param("hash", UUID.randomUUID().toString()).update();
    }
}
