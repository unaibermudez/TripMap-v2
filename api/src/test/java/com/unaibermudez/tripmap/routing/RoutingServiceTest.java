package com.unaibermudez.tripmap.routing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(properties = { "tripmap.routing.min-interval=0s", "tripmap.routing.daily-quota=3" })
@Import(TestcontainersConfiguration.class)
class RoutingServiceTest {

    private static final List<List<Double>> POINTS = List.of(List.of(-2.93, 43.26), List.of(-2.17, 43.28));
    private static final String OK = """
            {"code":"Ok","routes":[{"distance":80000,"duration":3600,"geometry":{"coordinates":
            [[-2.9301,43.2601],[-2.93011,43.26011],[-2.5,43.3],[-2.1701,43.2801]]}}]}""";

    private static final List<String> REQUESTS = new CopyOnWriteArrayList<>();
    private static volatile int status = 200;
    private static volatile String response = OK;
    private static final HttpServer SERVER = start();

    private static HttpServer start() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
            server.createContext("/", exchange -> {
                REQUESTS.add(exchange.getRequestURI().toString());
                byte[] body = response.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(status, body.length);
                try (OutputStream out = exchange.getResponseBody()) {
                    out.write(body);
                }
            });
            server.start();
            return server;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void osrm(DynamicPropertyRegistry registry) {
        registry.add("tripmap.routing.base-url", () -> "http://localhost:" + SERVER.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        SERVER.stop(0);
    }

    @Autowired
    private RoutingService routing;

    @Autowired
    private JdbcTemplate jdbc;

    private final UUID user = UUID.randomUUID();

    @BeforeEach
    void reset() {
        jdbc.update("DELETE FROM route_cache");
        REQUESTS.clear();
        status = 200;
        response = OK;
    }

    @Test
    void returnsTheRoadWithItsEndsOnTheStops() {
        Route route = routing.drivingRoute(POINTS, user).orElseThrow();

        assertThat(REQUESTS).containsExactly(
                "/route/v1/driving/-2.93,43.26;-2.17,43.28?overview=full&geometries=geojson");
        // El punto a un metro del anterior se descarta.
        assertThat(route.coordinates())
                .containsExactly(POINTS.getFirst(), List.of(-2.5, 43.3), POINTS.getLast());
        assertThat(route.distanceM()).isEqualTo(80000);
        assertThat(route.durationS()).isEqualTo(3600);
    }

    @Test
    void theSecondTimeItComesFromTheCache() {
        Route first = routing.drivingRoute(POINTS, user).orElseThrow();

        assertThat(routing.drivingRoute(POINTS, user)).contains(first);
        assertThat(REQUESTS).hasSize(1);
    }

    @Test
    void noRoadIsAnAnswerAndIsCached() {
        status = 400;
        response = "{\"code\":\"NoRoute\"}";

        assertThat(routing.drivingRoute(POINTS, user)).isEmpty();
        assertThat(routing.drivingRoute(POINTS, user)).isEmpty();
        assertThat(REQUESTS).hasSize(1);
    }

    @Test
    void anUpstreamFailureIsRetryableAndNotCached() {
        status = 503;

        assertThatThrownBy(() -> routing.drivingRoute(POINTS, user)).isInstanceOf(RoutingUnavailableException.class);

        status = 200;
        assertThat(routing.drivingRoute(POINTS, user)).isPresent();
    }

    @Test
    void stopsAtTheDailyQuota() {
        for (int i = 0; i < 3; i++) {
            routing.drivingRoute(List.of(List.of(0.0, i + 0.0), List.of(1.0, i + 0.0)), user);
        }

        assertThatThrownBy(() -> routing.drivingRoute(POINTS, user))
                .isInstanceOf(RoutingQuotaExceededException.class);
        assertThat(routing.drivingRoute(POINTS, UUID.randomUUID())).isPresent();
    }
}
