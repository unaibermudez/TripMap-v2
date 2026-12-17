package com.unaibermudez.tripmap.ingest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * El fixture {@code fixtures/photos.csv} es sintético (Reykjavik, Sur y Jökulsárlón).
 * La 6.1 lo sustituye por el real con el mismo formato {@code lat,lng,taken_at}; los
 * números esperados de aquí habrá que recalcularlos entonces.
 */
@SpringBootTest
@Import(TestcontainersConfiguration.class)
class PhotoClustererTest {

    @Autowired
    private PhotoClusterer clusterer;

    @Autowired
    private JdbcTemplate jdbc;

    private UUID trip;

    private record Row(UUID id, Double lat, Double lng, LocalDateTime takenAt) {
    }

    private final List<Row> rows = new ArrayList<>();

    @BeforeEach
    void loadFixture() throws IOException {
        trip = UUID.randomUUID();
        UUID owner = jdbc.queryForObject("SELECT owner_id FROM trip WHERE slug = 'islandia-2026'", UUID.class);
        jdbc.update("""
                INSERT INTO trip (id, owner_id, slug, title, kind, visibility)
                VALUES (?, ?, ?, 'Fixture de fotos', 'JOURNEY', 'PRIVATE')""", trip, owner, "fotos-" + trip);
        List<String> lines = Files.readAllLines(
                Path.of("src/test/resources/fixtures/photos.csv"), StandardCharsets.UTF_8);
        for (String line : lines.subList(1, lines.size())) {
            String[] f = line.split(",", -1);
            Row row = new Row(UUID.randomUUID(), f[0].isEmpty() ? null : Double.valueOf(f[0]),
                    f[1].isEmpty() ? null : Double.valueOf(f[1]),
                    f[2].isEmpty() ? null : LocalDateTime.parse(f[2]));
            rows.add(row);
            jdbc.update("""
                    INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, taken_at, gps_lat, gps_lng)
                    VALUES (?, ?, ?, 10, 10, 100, ?, ?, ?)""", row.id(), trip, owner,
                    row.takenAt() == null ? null : Timestamp.valueOf(row.takenAt()), row.lat(), row.lng());
        }
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM trip WHERE id = ?", trip);
    }

    private static List<Integer> sizes(PhotoClusters result) {
        return result.groups().stream().map(PhotoGroup::photoCount).toList();
    }

    @Test
    void defaultsGiveOneGroupPerVisitInTimeOrder() {
        PhotoClusters result = clusterer.cluster(trip);

        // Hallgrímskirkja (mañana), Harpa, Hallgrímskirkja (noche), Skógafoss (con una foto sin hora),
        // Vík y Jökulsárlón
        assertThat(sizes(result)).containsExactly(6, 4, 3, 6, 3, 6);
        assertThat(result.groups()).extracting(PhotoGroup::firstAt).isSorted();
        assertThat(result.noise()).isEmpty();
        PhotoGroup first = result.groups().getFirst();
        assertThat(first.lat()).isBetween(64.141, 64.143);
        assertThat(first.lng()).isBetween(-21.928, -21.926);
        assertThat(first.firstAt()).isEqualTo(LocalDateTime.parse("2026-07-01T10:00:00"));
        assertThat(first.lastAt()).isEqualTo(LocalDateTime.parse("2026-07-01T10:15:00"));
    }

    @Test
    void sameSpotRevisitedAfterTheGapIsAnotherGroup() {
        PhotoClusters result = clusterer.cluster(trip);

        PhotoGroup morning = result.groups().get(0);
        PhotoGroup evening = result.groups().get(2);
        assertThat(evening.firstAt()).isEqualTo(LocalDateTime.parse("2026-07-01T21:00:00"));
        assertThat(evening.lat()).isCloseTo(morning.lat(), org.assertj.core.data.Offset.offset(0.001));
        assertThat(evening.photoIds()).doesNotContainAnyElementsOf(morning.photoIds());
    }

    @Test
    void aLongerGapMergesTheVisits() {
        // La mañana y la noche en Hallgrímskirkja distan 10 h 45 min
        PhotoClusters result = clusterer.cluster(trip, 300, 1, 12);

        assertThat(sizes(result)).containsExactly(9, 4, 6, 3, 6);
    }

    @Test
    void epsChangesTheResult() {
        // A 1,5 km Hallgrímskirkja y Harpa son el mismo lugar; la pausa de 2 h no corta
        PhotoClusters wide = clusterer.cluster(trip, 1500, 1, 6);

        assertThat(sizes(wide)).containsExactly(10, 3, 6, 3, 6);
        // A 50 m, cada ráfaga (puntos a ~22 m entre sí) sigue unida y no se funde con otra
        PhotoClusters narrow = clusterer.cluster(trip, 50, 1, 6);
        assertThat(sizes(narrow)).containsExactly(6, 4, 3, 6, 3, 6);
    }

    @Test
    void withoutTimeAPhotoJoinsTheLastVisitAndCannotCut() {
        PhotoClusters result = clusterer.cluster(trip);

        UUID untimed = rows.stream().filter(r -> r.lat() != null && r.takenAt() == null).findFirst().orElseThrow().id();
        PhotoGroup skogafoss = result.groups().get(3);
        assertThat(skogafoss.photoIds()).contains(untimed).last().isEqualTo(untimed);
        assertThat(skogafoss.firstAt()).isEqualTo(LocalDateTime.parse("2026-07-02T10:00:00"));
    }

    @Test
    void photosWithoutGpsStayOutOfTheGroups() {
        PhotoClusters result = clusterer.cluster(trip);

        List<UUID> expected = rows.stream().filter(r -> r.lat() == null).map(Row::id).toList();
        assertThat(expected).hasSize(2);
        assertThat(result.withoutGps()).containsExactlyInAnyOrderElementsOf(expected);
        assertThat(result.groups().stream().flatMap(g -> g.photoIds().stream()).toList())
                .doesNotContainAnyElementsOf(expected);
    }

    @Test
    void minPointsTurnsSmallPlacesIntoNoise() {
        // Vík tiene 3 fotos y no llega a 4
        PhotoClusters result = clusterer.cluster(trip, 300, 4, 6);

        assertThat(sizes(result)).containsExactly(6, 4, 3, 6, 6);
        assertThat(result.noise()).hasSize(3);
    }

    @Test
    void tripWithoutLocatedPhotosHasNoGroups() {
        jdbc.update("UPDATE photo SET gps_lat = NULL, gps_lng = NULL WHERE trip_id = ?", trip);

        PhotoClusters result = clusterer.cluster(trip);

        assertThat(result.groups()).isEmpty();
        assertThat(result.withoutGps()).hasSize(rows.size());
    }

    @Test
    void rejectsNonsenseParameters() {
        assertThatThrownBy(() -> clusterer.cluster(trip, 0, 1, 6)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> clusterer.cluster(trip, 300, 0, 6)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> clusterer.cluster(trip, 300, 1, 0)).isInstanceOf(IllegalArgumentException.class);
    }
}
