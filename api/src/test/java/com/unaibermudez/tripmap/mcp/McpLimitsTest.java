package com.unaibermudez.tripmap.mcp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.identity.McpCallers.Caller;
import com.unaibermudez.tripmap.identity.McpTestTokens;
import com.unaibermudez.tripmap.mcp.McpClient.Era;
import com.unaibermudez.tripmap.platform.RateLimitedException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Los límites por conexión, por cuenta y a la vez, con valores que se alcanzan en un test. */
@SpringBootTest(properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.mcp-connection.capacity=3", "tripmap.rate-limit.mcp-connection.period=1h",
        "tripmap.rate-limit.mcp-account.capacity=5", "tripmap.rate-limit.mcp-account.period=1h",
        "tripmap.rate-limit.mcp-unauthenticated.capacity=2", "tripmap.rate-limit.mcp-unauthenticated.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class McpLimitsTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private McpLimits limits;

    private McpClient client;

    @BeforeEach
    void client() {
        client = new McpClient(mvc);
    }

    @Test
    void eachConnectionAndEachAccountHaveTheirOwnLimit() {
        UUID user = user();
        var first = McpTestTokens.connect(jdbc, user, false, false);
        var second = McpTestTokens.connect(jdbc, user, false, false);

        for (int i = 0; i < 3; i++) {
            assertThat(list(first.token())).hasStatus(HttpStatus.OK);
        }
        assertRateLimited(list(first.token()));
        // La otra conexión de la cuenta sigue, hasta el límite de la cuenta.
        assertThat(list(second.token())).hasStatus(HttpStatus.OK);
        assertThat(list(second.token())).hasStatus(HttpStatus.OK);
        assertRateLimited(list(second.token()));
        // Y a otra cuenta, desde la misma dirección, no le afecta.
        assertThat(list(McpTestTokens.connect(jdbc, user(), false, false).token())).hasStatus(HttpStatus.OK);
    }

    @Test
    void withoutAValidTokenTheLimitIsPerAddressAndDoesNotTouchTheValidOnes() {
        String ip = "203.0.113.77";
        assertThat(from(ip, null)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(from(ip, "inventado")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertRateLimited(from(ip, "inventado"));
        assertThat(from(ip, McpTestTokens.connect(jdbc, user(), false, false).token())).hasStatus(HttpStatus.OK);
    }

    @Test
    void onlyAFewAtOnce() {
        Caller caller = caller();
        List<McpLimits.Slot> open = new ArrayList<>(List.of(limits.enter(caller), limits.enter(caller)));
        assertFull(caller);
        for (int i = McpLimits.PER_CONNECTION; i < McpLimits.TOTAL; i++) {
            open.add(limits.enter(caller()));
        }
        assertFull(caller());
        open.forEach(McpLimits.Slot::close);
        limits.enter(caller()).close();
    }

    @Test
    void anAccountWithSeveralConnectionsLeavesRoomForTheOthers() {
        UUID user = UUID.randomUUID();
        List<McpLimits.Slot> open = new ArrayList<>();
        for (int i = 0; i < McpLimits.PER_ACCOUNT; i++) {
            open.add(limits.enter(new Caller(UUID.randomUUID(), user, Set.of())));
        }
        assertFull(new Caller(UUID.randomUUID(), user, Set.of()));
        open.add(limits.enter(caller()));

        open.removeFirst().close();
        open.add(limits.enter(new Caller(UUID.randomUUID(), user, Set.of())));
        open.forEach(McpLimits.Slot::close);
    }

    /** Si los fallos no dejaran su hueco, estos cuatro llenarían los de la cuenta y la siguiente daría 429. */
    @Test
    void failedRequestsLeaveTheSlotsOfTheAccount() {
        UUID user = user();
        for (int i = 0; i < McpLimits.PER_ACCOUNT / McpLimits.PER_CONNECTION; i++) {
            String token = McpTestTokens.connect(jdbc, user, false, false).token();
            for (Era era : Era.values()) {
                assertThat(client.request(era, token, "tools/list", Map.of()).content("{\"roto"))
                        .hasStatus(HttpStatus.BAD_REQUEST);
            }
        }
        assertThat(list(McpTestTokens.connect(jdbc, user, false, false).token())).hasStatus(HttpStatus.OK);
    }

    private void assertFull(Caller caller) {
        assertThatExceptionOfType(RateLimitedException.class).isThrownBy(() -> limits.enter(caller));
    }

    private static Caller caller() {
        return new Caller(UUID.randomUUID(), UUID.randomUUID(), Set.of());
    }

    private MvcTestResult list(String token) {
        return client.send(Era.MODERN, token, "tools/list", Map.of());
    }

    private MvcTestResult from(String ip, String token) {
        return client.request(Era.MODERN, token, "tools/list", Map.of()).with(request -> {
            request.setRemoteAddr(ip);
            return request;
        }).exchange();
    }

    private static void assertRateLimited(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(result.getResponse().getHeader(HttpHeaders.RETRY_AFTER)).isNotNull();
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (:id, :email, 'USER', now())")
                .param("id", id).param("email", id + "@example.com").update();
        return id;
    }
}
