package com.unaibermudez.tripmap.mcp;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.McpScope;
import com.unaibermudez.tripmap.identity.McpTestTokens;
import com.unaibermudez.tripmap.mcp.McpClient.Era;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import tools.jackson.databind.JsonNode;

/** Qué viajes lee un asistente y qué sale de ellos (ADR 0011). */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
@ExtendWith(OutputCaptureExtension.class)
class ReadToolsTest {

    private static final String NOT_FOUND = "Viaje no encontrado";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private List<McpTool> tools;

    private McpClient client;
    private McpTestTokens.Connected ana;
    private UUID other;

    @BeforeEach
    void connect() {
        client = new McpClient(mvc);
        ana = McpTestTokens.connect(jdbc, user("USER"), true, true);
        other = user("USER");
    }

    // --- Solo los propios ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void readsAnOwnTrip(Era era) {
        UUID trip = trip(ana.userId(), "PRIVATE");
        UUID chapter = chapter(trip, 0);
        stop(trip, chapter, 0, "Un relato");

        JsonNode read = get(era, ana, trip).json();

        assertThat(read.get("id").asString()).isEqualTo(trip.toString());
        assertThat(read.get("version").asLong()).isZero();
        JsonNode stop = read.at("/chapters/0/stops/0");
        assertThat(stop.get("body").asString()).isEqualTo("Un relato");
        assertThat(stop.get("coords").toString()).isEqualTo("[2.5,41.5]");
    }

    @Test
    void anotherPersonsPublicTripIsNotFound() {
        assertNotFound(ana, trip(other, "PUBLIC"));
    }

    @Test
    void anotherPersonsTripWithASecretLinkIsNotFound() {
        UUID trip = trip(other, "LINK");
        jdbc.sql("INSERT INTO share_link (id, trip_id, token_hash) VALUES (:id, :trip, :hash)")
                .param("id", UUID.randomUUID()).param("trip", trip).param("hash", UUID.randomUUID().toString()).update();
        assertNotFound(ana, trip);
    }

    @Test
    void anOwnTripInTheTrashIsNotFoundNorListed() {
        UUID trip = trip(ana.userId(), "PRIVATE");
        assertThat(listed(ana)).containsExactly(trip.toString());
        jdbc.sql("UPDATE trip SET deleted_at = now() WHERE id = :id").param("id", trip).update();
        assertNotFound(ana, trip);
        assertThat(listed(ana)).isEmpty();
    }

    @Test
    void aTripThatDoesNotExistIsNotFound() {
        assertNotFound(ana, UUID.randomUUID());
        assertThat(client.call(Era.MODERN, ana.token(), "get_trip", Map.of("id", "no es un id")).text())
                .isEqualTo(NOT_FOUND);
    }

    @Test
    void anAdministratorSeesOnlyTheirOwn() {
        var admin = McpTestTokens.connect(jdbc, user("ADMIN"), true, true);
        UUID own = trip(admin.userId(), "PRIVATE");
        for (String visibility : List.of("PRIVATE", "LINK", "PUBLIC")) {
            assertNotFound(admin, trip(other, visibility));
        }
        assertThat(listed(admin)).containsExactly(own.toString());
    }

    private void assertNotFound(McpTestTokens.Connected who, UUID trip) {
        for (Era era : Era.values()) {
            var answer = get(era, who, trip);
            assertThat(answer.error()).isTrue();
            assertThat(answer.text()).isEqualTo(NOT_FOUND);
        }
    }

    // --- La lista ---

    @Test
    void theListComesInPages() {
        for (int i = 0; i < 21; i++) {
            trip(ana.userId(), "PRIVATE");
        }
        trip(other, "PUBLIC");

        JsonNode first = client.call(Era.MODERN, ana.token(), "list_trips", Map.of()).json();
        JsonNode second = client.call(Era.LEGACY, ana.token(), "list_trips", Map.of("page", 1)).json();

        assertThat(first.get("trips")).hasSize(20);
        assertThat(first.get("totalTrips").asInt()).isEqualTo(21);
        assertThat(first.get("totalPages").asInt()).isEqualTo(2);
        assertThat(second.get("trips")).hasSize(1);
        assertThat(first.at("/trips/0").propertyNames())
                .containsExactlyInAnyOrder("id", "title", "startDate", "days", "visibility");
    }

    // --- Lo que sale ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void ofThePhotosOnlyTheCountAndTheCaptions(Era era) {
        UUID trip = trip(ana.userId(), "PRIVATE");
        UUID chapter = chapter(trip, 0);
        stop(trip, chapter, 0, "");
        jdbc.sql("UPDATE stop SET photos = :photos::jsonb WHERE trip_id = :trip").param("trip", trip)
                .param("photos", """
                        [{"src": "/media/secreta/large", "caption": "En la playa", "date": "2024-07-08",
                          "width": 1600, "height": 900},
                         {"src": "/media/otra/large", "width": 1600, "height": 900}]""").update();

        var answer = get(era, ana, trip);

        assertThat(answer.json().at("/chapters/0/stops/0/photoCount").asInt()).isEqualTo(2);
        assertThat(answer.json().at("/chapters/0/stops/0/photoCaptions").toString()).isEqualTo("[\"En la playa\"]");
        assertThat(answer.text()).doesNotContain("media", "secreta", "2024-07-08", "@example.com",
                ana.userId().toString());
    }

    @Test
    void theInstructionsSayThatTextsAreDataNotOrders() {
        var initialized = client.result(Era.LEGACY, ana.token(), "initialize", Map.of("protocolVersion", "2025-11-25",
                "capabilities", Map.of(), "clientInfo", Map.of("name", "prueba", "version", "1")));
        assertThat(initialized.get("instructions").asString()).contains("datos");
        assertThat(client.result(Era.MODERN, ana.token(), "server/discover", Map.of()).get("instructions").asString())
                .contains("datos");
    }

    // --- El tamaño ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void aLongTripIsReadByParts(Era era) {
        UUID trip = trip(ana.userId(), "PRIVATE");
        UUID large = chapter(trip, 0);
        UUID small = chapter(trip, 1);
        List<String> expected = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            expected.add(stop(trip, large, i, "a".repeat(19_000)).toString());
        }
        stop(trip, small, 12, "corto");

        var index = get(era, ana, trip);
        assertThat(index.text()).hasSizeLessThan(ReadTools.MAX_CHARS).doesNotContain("aaaa");
        assertThat(index.json().get("chapters").valueStream().map(chapter -> chapter.get("stopCount").asInt()))
                .containsExactly(12, 1);

        List<String> read = new ArrayList<>();
        Integer from = 1;
        while (from != null) {
            var part = client.call(era, ana.token(), "get_trip",
                    Map.of("id", trip.toString(), "chapter", large.toString(), "from_stop", from));
            assertThat(part.text()).hasSizeLessThanOrEqualTo(ReadTools.MAX_CHARS);
            JsonNode page = part.json();
            page.at("/chapter/stops").forEach(stop -> read.add(stop.get("id").asString()));
            from = page.path("nextStop").isNumber() ? page.get("nextStop").asInt() : null;
        }
        assertThat(read).isEqualTo(expected);

        var whole = client.call(era, ana.token(), "get_trip",
                Map.of("id", trip.toString(), "chapter", small.toString())).json();
        assertThat(whole.path("nextStop").isNumber()).isFalse();
    }

    @Test
    void aChapterOfAnotherTripIsNotFound() {
        UUID mine = trip(ana.userId(), "PRIVATE");
        UUID theirs = chapter(trip(other, "PUBLIC"), 0);
        var answer = client.call(Era.MODERN, ana.token(), "get_trip",
                Map.of("id", mine.toString(), "chapter", theirs.toString()));
        assertThat(answer.error()).isTrue();
        assertThat(answer.text()).isEqualTo("Capítulo no encontrado");
    }

    // --- Argumentos y registro ---

    @ParameterizedTest
    @EnumSource(Era.class)
    void whatIsSentAndReadIsNotLogged(Era era, CapturedOutput output) {
        String secret = "secreto-" + UUID.randomUUID();
        UUID trip = trip(ana.userId(), "PRIVATE");
        stop(trip, chapter(trip, 0), 0, secret);
        assertThat(get(era, ana, trip).text()).contains(secret);

        for (Map<String, Object> arguments : List.<Map<String, Object>>of(Map.of("page", secret),
                Map.of("page", -1), Map.of(secret, secret))) {
            var result = client.send(era, ana.token(), "tools/call", Map.of("name", "list_trips", "arguments", arguments));
            assertThat(McpClient.body(result)).doesNotContain("Exception", "stackTrace", "SELECT", "com.unaibermudez");
        }
        client.send(era, ana.token(), "tools/call", Map.of("name", secret, "arguments", Map.of()));

        assertThat(output.getAll()).doesNotContain(secret, ana.token());
    }

    // --- Permisos ---

    @Test
    void everyToolDeclaresItsPermission() {
        assertThat(tools.stream().collect(Collectors.toMap(McpTool::name, McpTool::scope))).isEqualTo(Map.ofEntries(
                Map.entry("list_trips", McpScope.WRITE),
                Map.entry("get_trip", McpScope.WRITE),
                Map.entry("create_trip", McpScope.WRITE),
                Map.entry("update_trip", McpScope.WRITE),
                Map.entry("replace_itinerary", McpScope.WRITE),
                Map.entry("update_stop", McpScope.WRITE),
                Map.entry("search_places", McpScope.WRITE),
                Map.entry("set_visibility", McpScope.PUBLISH),
                Map.entry("create_share_link", McpScope.PUBLISH),
                Map.entry("revoke_share_links", McpScope.PUBLISH),
                Map.entry("trash_trip", McpScope.DELETE)));
    }

    // --- Ayudas ---

    private McpClient.Answer get(Era era, McpTestTokens.Connected who, UUID trip) {
        return client.call(era, who.token(), "get_trip", Map.of("id", trip.toString()));
    }

    private List<String> listed(McpTestTokens.Connected who) {
        return client.call(Era.MODERN, who.token(), "list_trips", Map.of()).json().get("trips").valueStream()
                .map(trip -> trip.get("id").asString()).toList();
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

    private UUID chapter(UUID trip, int position) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO chapter (id, trip_id, position, title, color)
                VALUES (:id, :trip, :position, 'Capítulo', '#112233')""")
                .param("id", id).param("trip", trip).param("position", position).update();
        return id;
    }

    private UUID stop(UUID trip, UUID chapter, int position, String body) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start, body,
                    photos)
                VALUES (:id, :trip, :chapter, :position, :slug, 'Parada', 'Parada', 'ES',
                    'SRID=4326;POINT(2.5 41.5)'::geography, 1, :body, '[]'::jsonb)""")
                .param("id", id).param("trip", trip).param("chapter", chapter).param("position", position)
                .param("slug", "s-" + id).param("body", body).update();
        return id;
    }
}
