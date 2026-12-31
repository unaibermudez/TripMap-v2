package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** El enganche entre el viaje y las rutas, con un OSRM simulado. */
@SpringBootTest(properties = "tripmap.routing.min-interval=0s")
@Import(TestcontainersConfiguration.class)
class RoadRoutesTest {

    private static final HttpServer SERVER = start();

    private static HttpServer start() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
            server.createContext("/", exchange -> {
                byte[] body = """
                        {"code":"Ok","routes":[{"distance":1000,"duration":60,"geometry":{"coordinates":
                        [[0,0],[0.5,0.5],[1,1]]}}]}""".getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, body.length);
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
    private RoadRoutes roads;

    @Autowired
    private RoadRoutesBackfill backfill;

    @Autowired
    private TripRepository trips;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void asksForTheMissingLegsOnceAndStoresThem() {
        UUID tripId = trips.findBySlug("dolomitas-5-dias").orElseThrow().getId();
        jdbc.update("DELETE FROM route_segment WHERE stop_id IN (SELECT id FROM stop WHERE trip_id = ?)", tripId);
        jdbc.update("DELETE FROM job");

        backfill.run(null);
        backfill.run(null);
        List<String> jobs = jdbc.queryForList(
                "SELECT payload::text FROM job WHERE payload->>'tripId' = ?", String.class, tripId.toString());
        assertThat(jobs).hasSize(12).doesNotHaveDuplicates();

        // En la papelera acaban sin fallar, que los repetiría, y sin guardar nada.
        jdbc.update("UPDATE trip SET deleted_at = now() WHERE id = ?", tripId);
        jobs.forEach(roads::handle);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM route_segment r JOIN stop s ON s.id = r.stop_id WHERE s.trip_id = ?""",
                Integer.class, tripId)).isZero();
        jdbc.update("UPDATE trip SET deleted_at = NULL WHERE id = ?", tripId);

        jobs.forEach(roads::handle);
        jobs.forEach(roads::handle);

        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM route_segment r JOIN stop s ON s.id = r.stop_id
                WHERE s.trip_id = ? AND r.source = 'OSRM' AND r.distance_m = 1000""", Integer.class, tripId))
                .isEqualTo(12);
    }
}
