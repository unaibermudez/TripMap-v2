package com.unaibermudez.tripmap.mcp;

import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.McpTestTokens;
import com.unaibermudez.tripmap.mcp.McpClient.Era;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.JsonNode;

/** La búsqueda de lugares y los límites de lo que hace un asistente, con un Nominatim simulado. */
@SpringBootTest(properties = {
        "tripmap.geocoding.min-interval=10ms",
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.geocode.capacity=3", "tripmap.rate-limit.geocode.period=1h",
        "tripmap.rate-limit.mcp-geocode-day.capacity=2",
        "tripmap.rate-limit.mcp-writes.capacity=2", "tripmap.rate-limit.mcp-writes.period=1h",
        "tripmap.rate-limit.mcp-publish-day.capacity=1"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class WriteLimitsTest {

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
    private JdbcClient jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private McpClient client;
    private McpTestTokens.Connected ana;

    @BeforeEach
    void connect() {
        NOMINATIM.resetAll();
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("""
                [{"lat": "43.32", "lon": "-1.98", "name": "Donostia", "display_name": "Donostia, Gipuzkoa, España",
                  "address": {"country_code": "es"}}]""")));
        client = new McpClient(mvc);
        ana = connected();
    }

    @Test
    void aPlaceComesReadyForAStop() {
        JsonNode place = search(ana, "Donostia").json().at("/places/0");
        assertThat(place.get("name").asString()).isEqualTo("Donostia");
        assertThat(place.get("country").asString()).isEqualTo("ES");
        assertThat(place.get("coords").toString()).isEqualTo("[-1.98,43.32]");
    }

    @Test
    void theWebAndTheAssistantShareTheLimitOfSearches() {
        for (int i = 0; i < 3; i++) {
            assertThat(webSearch(ana)).hasStatus(HttpStatus.OK);
        }
        assertLimited(search(ana, "Donostia"));

        var other = connected();
        search(other, "Donostia").json();
        assertThat(webSearch(other)).hasStatus(HttpStatus.OK);
        assertThat(webSearch(other)).hasStatus(HttpStatus.OK);
        assertThat(webSearch(other)).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
    }

    @Test
    void theAssistantAlsoHasADailyLimitPerAccount() {
        search(ana, "Donostia").json();
        search(ana, "Donostia").json();
        var again = McpTestTokens.connect(jdbc, ana.userId(), false, false);
        assertLimited(search(again, "Donostia"));
    }

    @Test
    void changesHaveTheirOwnLimitPerAccount() {
        create(ana).json();
        create(ana).json();
        assertLimited(create(McpTestTokens.connect(jdbc, ana.userId(), false, false)));

        assertThat(client.call(Era.LEGACY, ana.token(), "list_trips", Map.of()).json().get("trips")).hasSize(2);
        create(connected()).json();
    }

    /** Al segundo aún le queda un cambio por minuto: lo para el límite por día. */
    @Test
    void changingWhoSeesATripAlsoHasADailyLimitPerAccount() {
        Map<String, Object> link = Map.of("id", UUID.randomUUID(), "expiry", "NEVER");
        var first = McpTestTokens.connect(jdbc, ana.userId(), true, false);
        assertThat(client.call(Era.MODERN, first.token(), "create_share_link", link).text())
                .isEqualTo("Viaje no encontrado");
        var second = McpTestTokens.connect(jdbc, ana.userId(), true, false);
        assertLimited(client.call(Era.LEGACY, second.token(), "create_share_link", link));
    }

    private static void assertLimited(McpClient.Answer answer) {
        assertThat(answer.error()).isTrue();
        assertThat(answer.text()).startsWith("Demasiadas peticiones. Espera ");
    }

    private McpClient.Answer search(McpTestTokens.Connected who, String query) {
        return client.call(Era.MODERN, who.token(), "search_places", Map.of("query", query));
    }

    private McpClient.Answer create(McpTestTokens.Connected who) {
        return client.call(Era.MODERN, who.token(), "create_trip", Map.of("title", "Viaje"));
    }

    private MvcTestResult webSearch(McpTestTokens.Connected who) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(who.userId().toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        String token = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(),
                claims)).getTokenValue();
        return mvc.get().uri("/api/v1/geocode?q=Donostia").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .exchange();
    }

    private McpTestTokens.Connected connected() {
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (:id, :email, 'USER', now())")
                .param("id", id).param("email", id + "@example.com").update();
        return McpTestTokens.connect(jdbc, id, false, false);
    }
}
