package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpMethod;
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
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/** Con el servidor MCP apagado, lo normal en {@code prod}. */
@SpringBootTest(properties = "tripmap.mcp.enabled=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class McpDisabledTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private ApplicationContext context;

    @Autowired
    private McpConnections connections;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @ParameterizedTest
    @ValueSource(strings = {"/mcp", "/mcp/algo", "/oauth/token", "/oauth/revoke", "/oauth/authorize",
            "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp",
            "/.well-known/oauth-authorization-server",
            "/api/v1/auth/connection-requests/b7e0a1f4-3b0e-4c56-9d6e-000000000001",
            "/api/v1/auth/connection-requests/b7e0a1f4-3b0e-4c56-9d6e-000000000001/approve",
            "/api/v1/auth/connection-requests/b7e0a1f4-3b0e-4c56-9d6e-000000000001/cancel"})
    void everyRouteIs404WithAnyMethod(String path) {
        for (HttpMethod method : HttpMethod.values()) {
            // Estos dos los corta antes, con un 400, el firewall de Spring Security, en toda la aplicación.
            if (method.equals(HttpMethod.TRACE) || method.equals(HttpMethod.QUERY)) {
                continue;
            }
            MvcTestResult result = mvc.perform(MockMvcRequestBuilders.request(method, path)
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED));
            assertThat(result.getResponse().getStatus()).as(method + " " + path).isEqualTo(404);
            assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        }
    }

    @Test
    void nothingOfTheServerIsCreated() {
        assertThat(java.util.Arrays.stream(context.getBeanDefinitionNames()).map(context::getType)
                .filter(type -> type != null).map(Class::getName))
                .noneMatch(name -> name.startsWith("com.unaibermudez.tripmap.mcp.")
                        || name.startsWith("io.modelcontextprotocol."));
    }

    @Test
    void theWebKnowsItIsOff() {
        assertThat(mvc.get().uri("/api/v1/auth/providers")).bodyJson().extractingPath("$.mcp").isEqualTo(false);
    }

    /** Apagarlo corta el acceso, pero la conexión se conserva y se puede quitar. */
    @Test
    void connectionsAreKeptAndCanBeRevoked() {
        UUID user = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", user, user + "@example.com");
        String token = McpConnectionsTest.connect(context, user).accessToken();

        assertThat(mvc.post().uri("/mcp").header("Authorization", "Bearer " + token)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(connections.list(user)).hasSize(1);
        assertThat(connections.disconnect(user, connections.list(user).getFirst().id())).isTrue();
    }

    /** Quien tenga una copia de antes de apagarlo la puede restaurar. */
    @Test
    void aBackupCanStillBeRestored() {
        UUID user = UUID.randomUUID();
        UUID trip = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", user, user + "@example.com");
        jdbc.update("""
                INSERT INTO trip (id, owner_id, slug, title, kind, visibility, last_written_by_assistant)
                VALUES (?, ?, ?, 'Estropeado', 'JOURNEY', 'PRIVATE', true)""", trip, user, "t-" + trip);
        jdbc.update("""
                INSERT INTO itinerary_backup (trip_id, title, itinerary, saved_at)
                VALUES (?, 'Bueno', '{"chapters": []}', now())""", trip);
        Instant now = Instant.now();
        String bearer = "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), JwtClaimsSet.builder().issuer(issuer)
                        .subject(user.toString()).issuedAt(now).expiresAt(now.plusSeconds(600))
                        .claim("roles", List.of("USER")).build())).getTokenValue();

        assertThat(mvc.get().uri("/api/v1/trips/" + trip + "/backup").header("Authorization", bearer)).bodyJson()
                .extractingPath("$.savedAt").isNotNull();
        assertThat(mvc.post().uri("/api/v1/trips/" + trip + "/backup/restore").header("Authorization", bearer)
                .header("If-Match", "\"0\"")).hasStatus(HttpStatus.OK);
        assertThat(jdbc.queryForObject("SELECT title FROM trip WHERE id = ?", String.class, trip)).isEqualTo("Bueno");
    }

    @Test
    void productionStartsWithItOff() throws Exception {
        var prod = new YamlPropertySourceLoader().load("prod", new ClassPathResource("application-prod.yaml"));
        assertThat(prod.getFirst().getProperty("tripmap.mcp.enabled")).isEqualTo(false);
    }
}
