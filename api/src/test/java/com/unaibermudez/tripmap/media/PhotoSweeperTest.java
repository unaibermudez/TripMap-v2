package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.trips.PhotoReferences;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest(properties = "tripmap.photos.sweep=true")
@Import(TestcontainersConfiguration.class)
class PhotoSweeperTest {

    private static final UUID OWNER = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired
    private PhotoSweeper sweeper;

    @Autowired
    private PhotoReferences references;

    @Autowired
    private PhotoStorage storage;

    @Autowired
    private JdbcTemplate jdbc;

    private UUID photo(UUID tripId, Instant createdAt) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, created_at)
                VALUES (?, ?, ?, 10, 10, 100, ?)""", id, tripId, OWNER, Timestamp.from(createdAt));
        storage.put(PhotoService.key(id, "large"), new byte[] { 1 });
        storage.put(PhotoService.key(id, "thumb"), new byte[] { 1 });
        return id;
    }

    private boolean exists(UUID id) {
        return jdbc.queryForObject("SELECT count(*) FROM photo WHERE id = ?", Integer.class, id) == 1;
    }

    @Test
    void deletesWhatNoTripUsesAndKeepsTheRest() {
        UUID trip = jdbc.queryForObject("SELECT id FROM trip WHERE slug = 'islandia-2026'", UUID.class);
        Instant old = Instant.now().minus(3, ChronoUnit.DAYS);
        UUID unused = photo(trip, old);
        UUID tripless = photo(null, old);
        UUID recent = photo(trip, Instant.now());
        UUID used = photo(trip, old);
        UUID stop = jdbc.queryForObject("SELECT id FROM stop WHERE trip_id = ? LIMIT 1", UUID.class, trip);
        String before = jdbc.queryForObject("SELECT photos::text FROM stop WHERE id = ?", String.class, stop);
        jdbc.update("UPDATE stop SET photos = ?::jsonb WHERE id = ?",
                "[{\"src\":\"/media/" + used + "/large\",\"width\":10,\"height\":10}]", stop);
        try {
            assertThat(references.referencedAmong(List.of(used, unused))).isEqualTo(Set.of(used));

            sweeper.sweep();

            assertThat(exists(unused)).isFalse();
            assertThat(exists(tripless)).isFalse();
            assertThat(exists(recent)).isTrue();
            assertThat(exists(used)).isTrue();
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> storage.get(PhotoService.key(unused, "large")))
                    .isInstanceOf(RuntimeException.class);
            assertThat(storage.get(PhotoService.key(used, "large"))).isNotEmpty();
        } finally {
            jdbc.update("UPDATE stop SET photos = ?::jsonb WHERE id = ?", before, stop);
            jdbc.update("DELETE FROM photo WHERE id IN (?, ?)", used, recent);
        }
    }

    @Test
    void keepsPhotosWaitingInAProposalUntilItIsDiscarded() {
        UUID trip = jdbc.queryForObject("SELECT id FROM trip WHERE slug = 'islandia-2026'", UUID.class);
        Instant old = Instant.now().minus(3, ChronoUnit.DAYS);
        UUID pending = photo(trip, old);
        UUID leftOver = photo(trip, old);
        UUID batch = UUID.randomUUID();
        jdbc.update("INSERT INTO stop_proposal_batch (id, trip_id, status) VALUES (?, ?, 'READY')", batch, trip);
        UUID proposal = proposal(batch, "PENDING", pending);
        // Aceptada, pero esta foto no cupo en la parada (más de 50): tampoco se pierde.
        proposal(batch, "ACCEPTED", leftOver);
        try {
            sweeper.sweep();
            assertThat(exists(pending)).isTrue();
            assertThat(exists(leftOver)).isTrue();

            jdbc.update("UPDATE stop_proposal SET status = 'DISCARDED' WHERE id = ?", proposal);
            sweeper.sweep();
            assertThat(exists(pending)).isFalse();
            assertThat(exists(leftOver)).isTrue();
        } finally {
            jdbc.update("DELETE FROM stop_proposal_batch WHERE id = ?", batch);
            jdbc.update("DELETE FROM photo WHERE id = ?", leftOver);
        }
    }

    private UUID proposal(UUID batch, String status, UUID photo) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO stop_proposal (id, batch_id, position, lat, lng, photo_ids, status)
                VALUES (?, ?, 0, 64.1, -21.9, ARRAY[?::uuid], ?)""", id, batch, photo.toString(), status);
        return id;
    }
}
