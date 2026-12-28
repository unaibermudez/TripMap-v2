package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/** El changelog 11.2 borra las nueve plantillas corregidas, y solo esas, y el arranque las vuelve a cargar. */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class TextFixesReloadTest {

    private static final List<String> RELOADED = List.of("dolomitas-5-dias", "oeste-eeuu-15-dias", "noruega-14-dias",
            "australia-16-dias", "namibia-12-dias", "escocia-9-dias", "pirineos-8-dias", "marruecos-10-dias",
            "nueva-zelanda-15-dias");

    @Autowired
    private TripRepository trips;

    @Autowired
    private TripSeeder seeder;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void theChangelogRemovesTheFixedTemplatesAndTheSeederLoadsThemAgain() throws Exception {
        long tripsBefore = count("trip");
        long stopsBefore = count("stop");
        long routesBefore = count("route_segment");

        String sql = Files.readAllLines(Path.of("src/main/resources/db/changelog/11.2-recarga-textos.sql"),
                StandardCharsets.UTF_8).stream().filter(line -> !line.startsWith("--")).collect(Collectors.joining("\n"));
        jdbc.execute(sql);

        assertThat(RELOADED).noneMatch(trips::existsBySlug);
        assertThat(count("trip")).isEqualTo(tripsBefore - RELOADED.size());

        seeder.run(new DefaultApplicationArguments());

        assertThat(RELOADED).allMatch(trips::existsBySlug);
        assertThat(count("trip")).isEqualTo(tripsBefore);
        assertThat(count("stop")).isEqualTo(stopsBefore);
        assertThat(count("route_segment")).isEqualTo(routesBefore);
    }

    private long count(String table) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table, Long.class);
    }
}
