package com.unaibermudez.tripmap.mcp;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.identity.McpScope;
import com.unaibermudez.tripmap.identity.McpTestTokens;
import com.unaibermudez.tripmap.mcp.McpClient.Era;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/** El protocolo en sus dos generaciones, el acceso y los errores, con herramientas de prueba. */
@SpringBootTest
@AutoConfigureMockMvc
@Import({TestcontainersConfiguration.class, McpProtocolTest.Probes.class})
@ExtendWith(OutputCaptureExtension.class)
class McpProtocolTest {

    private static final String SECRET = "texto privado del viaje";

    @TestConfiguration
    static class Probes {

        private static final Map<String, Object> ANY = Map.of("type", "object");

        @Bean
        McpTool whoAmI() {
            return new McpTool("who_am_i", "Quién soy", "Prueba.", McpScope.WRITE, true, false, false, ANY,
                    arguments -> Map.of("user", CurrentUser.id(), "thread", Thread.currentThread().threadId()));
        }

        @Bean
        McpTool publishProbe() {
            return new McpTool("publish_probe", "Publicar", "Prueba.", McpScope.PUBLISH, false, false, false, ANY,
                    arguments -> Map.of("done", true));
        }

        @Bean
        McpTool broken() {
            return new McpTool("broken", "Rota", "Prueba.", McpScope.WRITE, true, false, false, ANY, arguments -> {
                throw new IllegalStateException("INSERT INTO trip VALUES ('" + SECRET + "')");
            });
        }
    }

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcClient jdbc;

    private McpClient client;
    private McpTestTokens.Connected ana;

    @BeforeEach
    void connect() {
        client = new McpClient(mvc);
        ana = McpTestTokens.connect(jdbc, user(), false, false);
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (:id, :email, 'USER', now())")
                .param("id", id).param("email", id + "@example.com").update();
        return id;
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void toolsRunOnTheRequestThreadWithItsAccount(Era era) {
        var answer = client.call(era, ana.token(), "who_am_i", Map.of()).json();

        assertThat(answer.get("user").asString()).isEqualTo(ana.userId().toString());
        // MockMvc atiende en el hilo del test, que es el que lleva el SecurityContext.
        assertThat(answer.get("thread").asLong()).isEqualTo(Thread.currentThread().threadId());
    }

    @Test
    void bothGenerationsAnswerOnTheSameUrl() {
        var initialized = client.result(Era.LEGACY, ana.token(), "initialize", Map.of("protocolVersion", "2025-06-18",
                "capabilities", Map.of(), "clientInfo", Map.of("name", "prueba", "version", "1")));
        assertThat(initialized.get("protocolVersion").asString()).isEqualTo("2025-06-18");

        var discovered = client.result(Era.MODERN, ana.token(), "server/discover", Map.of());
        assertThat(discovered.get("supportedVersions").toString()).isEqualTo("[\"2026-07-28\"]");
    }

    @Test
    void simultaneousAccountsDoNotMix() throws Exception {
        List<McpTestTokens.Connected> connections = new ArrayList<>();
        for (int i = 0; i < McpLimits.TOTAL; i++) {
            connections.add(McpTestTokens.connect(jdbc, user(), false, false));
        }
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(connections.size())) {
            List<Future<String>> seen = new ArrayList<>();
            for (int i = 0; i < connections.size(); i++) {
                McpTestTokens.Connected connection = connections.get(i);
                Era era = Era.values()[i % 2];
                seen.add(pool.submit(() -> {
                    start.await();
                    String last = null;
                    for (int n = 0; n < 5; n++) {
                        last = client.call(era, connection.token(), "who_am_i", Map.of()).json().get("user").asString();
                        assertThat(last).isEqualTo(connection.userId().toString());
                    }
                    return last;
                }));
            }
            start.countDown();
            for (Future<String> one : seen) {
                assertThat(one.get()).isNotNull();
            }
        }
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void aToolWithoutPermissionIsNotListedAndExplainsHowToGetIt(Era era) {
        assertThat(client.tools(era, ana.token())).contains("who_am_i", "list_trips", "get_trip")
                .doesNotContain("publish_probe");
        var denied = client.call(era, ana.token(), "publish_probe", Map.of());
        assertThat(denied.error()).isTrue();
        assertThat(denied.text()).isEqualTo(McpDispatcher.NOT_GRANTED);

        String publisher = McpTestTokens.connect(jdbc, ana.userId(), true, false).token();
        assertThat(client.tools(era, publisher)).contains("publish_probe");
        assertThat(client.call(era, publisher, "publish_probe", Map.of()).error()).isFalse();
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void aFailureDoesNotLeakItsCause(Era era, CapturedOutput output) {
        var failed = client.call(era, ana.token(), "broken", Map.of());

        assertThat(failed.error()).isTrue();
        assertThat(failed.text()).isEqualTo(McpDispatcher.FAILED);
        assertThat(output.getAll()).contains("Falla la herramienta broken")
                .doesNotContain(SECRET).doesNotContain(ana.token());
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void anUnreadableRequestDoesNotLeakATraceNorIsLogged(Era era, CapturedOutput output) {
        var result = client.request(era, ana.token(), "tools/list", Map.of()).content("{\"" + SECRET).exchange();

        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(McpClient.body(result)).doesNotContain("stackTrace").doesNotContain("io.modelcontextprotocol");
        assertThat(output.getAll()).doesNotContain(SECRET);
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void anyOriginIsRejected(Era era) {
        for (String origin : List.of("https://evil.example", "http://localhost", "null")) {
            assertThat(client.request(era, ana.token(), "tools/list", Map.of()).header(HttpHeaders.ORIGIN, origin))
                    .hasStatus(HttpStatus.FORBIDDEN);
        }
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void aBodyOverTheLimitIsRejected(Era era) {
        assertThat(client.request(era, ana.token(), "tools/list", Map.of())
                .content(" ".repeat(McpTransports.MAX_BODY_BYTES + 1))).hasStatus(HttpStatus.CONTENT_TOO_LARGE);
    }

    @Test
    void onlyPostIsServed() {
        assertThat(mvc.get().uri("/mcp").header(HttpHeaders.AUTHORIZATION, "Bearer " + ana.token()))
                .hasStatus(HttpStatus.METHOD_NOT_ALLOWED);
        assertThat(mvc.delete().uri("/mcp").header(HttpHeaders.AUTHORIZATION, "Bearer " + ana.token()))
                .hasStatus(HttpStatus.METHOD_NOT_ALLOWED);
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void withoutAValidTokenItSaysWhereToGetOne(Era era) {
        String expired = McpTestTokens.token(jdbc, ana.connectionId(), Instant.now().minusSeconds(1));
        for (String token : new String[] {null, "inventado", expired}) {
            assertUnauthorized(era, token);
        }
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void revokingTheConnectionCutsTheNextRequest(Era era) {
        assertThat(client.tools(era, ana.token())).isNotEmpty();
        jdbc.sql("UPDATE mcp_connection SET revoked_at = now() WHERE id = :id").param("id", ana.connectionId()).update();
        assertUnauthorized(era, ana.token());
    }

    @ParameterizedTest
    @EnumSource(Era.class)
    void disablingTheAccountCutsTheNextRequest(Era era) {
        assertThat(client.tools(era, ana.token())).isNotEmpty();
        jdbc.sql("UPDATE app_user SET disabled_at = now() WHERE id = :id").param("id", ana.userId()).update();
        assertUnauthorized(era, ana.token());
    }

    private void assertUnauthorized(Era era, String token) {
        var result = client.send(era, token, "tools/list", Map.of());
        assertThat(result).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(result.getResponse().getHeader(HttpHeaders.WWW_AUTHENTICATE)).startsWith("Bearer ")
                .contains("resource_metadata=\"http://localhost:8080/.well-known/oauth-protected-resource/mcp\"");
    }

    @Test
    void usingAToolRecordsWhenEvenIfItFails() {
        assertThat(lastUse()).isNull();
        client.tools(Era.MODERN, ana.token());
        assertThat(lastUse()).isNull();
        client.call(Era.MODERN, ana.token(), "broken", Map.of());
        assertThat(lastUse()).isNotNull();
    }

    private Object lastUse() {
        return jdbc.sql("SELECT last_used_at FROM mcp_connection WHERE id = :id").param("id", ana.connectionId())
                .query((rs, i) -> java.util.Optional.ofNullable(rs.getTimestamp(1))).single().orElse(null);
    }

    @Test
    void oauthFormsOverSixteenKilobytesAreRejected() {
        for (String path : List.of("/oauth/token", "/oauth/revoke")) {
            assertThat(mvc.post().uri(path).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .content("token=" + "a".repeat(16 * 1024))).hasStatus(HttpStatus.CONTENT_TOO_LARGE);
        }
    }
}
