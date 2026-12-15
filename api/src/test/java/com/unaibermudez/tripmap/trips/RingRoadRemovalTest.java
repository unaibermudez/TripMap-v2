package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** El changelog 3.7 borra la plantilla antigua de producción con todo lo suyo, y solo esa. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class RingRoadRemovalTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired
    private TripRepository trips;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void theChangelogRemovesTheOldTemplateWithItsStopsAndKeepsEverythingElse() throws Exception {
        Trip old = new Trip(AUTHOR_ID, "ring-road-8-dias", "Ring Road en 8 días", Trip.Kind.TEMPLATE,
                Trip.Visibility.PUBLIC);
        old.addChapter(0, "Sur", "#c2410c").addStop(UUID.randomUUID(), 0, "a", "A", "A", "IS",
                new GeometryFactory(new PrecisionModel(), 4326).createPoint(new Coordinate(-21.9, 64.1)), 1);
        trips.saveAndFlush(old);
        long before = jdbc.queryForObject("SELECT count(*) FROM trip", Long.class);

        String sql = Files.readAllLines(Path.of("src/main/resources/db/changelog/3.7-quita-ring-road.sql"),
                StandardCharsets.UTF_8).stream().filter(line -> !line.startsWith("--")).collect(Collectors.joining("\n"));
        jdbc.execute(sql);

        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE slug = 'ring-road-8-dias'", Long.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?::uuid", Long.class, old.getId())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip", Long.class)).isEqualTo(before - 1);
        assertThat(trips.existsBySlug("islandia-2026")).isTrue();
        assertThat(trips.existsBySlug("dolomitas-5-dias")).isTrue();
    }
}
