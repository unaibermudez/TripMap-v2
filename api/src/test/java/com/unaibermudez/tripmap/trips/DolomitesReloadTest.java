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
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** El changelog 11.1 borra la plantilla de las Dolomitas y el arranque la vuelve a cargar entera. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class DolomitesReloadTest {

    private static final String SLUG = "dolomitas-5-dias";

    @Autowired
    private TripRepository trips;

    @Autowired
    private TripSeeder seeder;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void theChangelogRemovesTheTemplateAndTheSeederLoadsItAgainWithItsPhotos() throws Exception {
        UUID old = trips.findBySlug(SLUG).orElseThrow().getId();
        // Un duplicado de otra persona, que no puede perder nada.
        UUID copyOwner = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", copyOwner, copyOwner + "@example.com");
        Trip copy = new Trip(copyOwner, "copia-" + copyOwner, "Copia", Trip.Kind.JOURNEY, Trip.Visibility.PRIVATE);
        copy.addChapter(0, "Uno", "#c2410c").addStop(UUID.randomUUID(), 0, "a", "A", "A", "IT",
                new GeometryFactory(new PrecisionModel(), 4326).createPoint(new Coordinate(11.7, 46.5)), 1);
        trips.saveAndFlush(copy);
        long before = jdbc.queryForObject("SELECT count(*) FROM trip", Long.class);

        String sql = Files.readAllLines(Path.of("src/main/resources/db/changelog/11.1-recarga-dolomitas.sql"),
                StandardCharsets.UTF_8).stream().filter(line -> !line.startsWith("--")).collect(Collectors.joining("\n"));
        jdbc.execute(sql);

        assertThat(trips.existsBySlug(SLUG)).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?", Long.class, old)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip", Long.class)).isEqualTo(before - 1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?", Long.class, copy.getId()))
                .isEqualTo(1);

        seeder.run(new DefaultApplicationArguments());

        UUID reloaded = trips.findBySlug(SLUG).orElseThrow().getId();
        assertThat(reloaded).isNotEqualTo(old);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ? AND jsonb_array_length(photos) >= 2",
                Long.class, reloaded)).isEqualTo(14);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM route_segment r JOIN stop s ON s.id = r.stop_id "
                + "WHERE s.trip_id = ?", Long.class, reloaded)).isEqualTo(12);
    }
}
