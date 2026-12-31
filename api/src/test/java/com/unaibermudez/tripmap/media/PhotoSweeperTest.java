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
        for (String variant : List.of("large", "thumb", "w800", "w1200")) {
            storage.put(PhotoService.key(id, variant), new byte[] { 1 });
        }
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
            for (String variant : List.of("large", "thumb", "w800", "w1200")) {
                assertThat(storage.exists(PhotoService.key(unused, variant))).as(variant).isFalse();
                assertThat(storage.exists(PhotoService.key(tripless, variant))).as(variant).isFalse();
                assertThat(storage.exists(PhotoService.key(used, variant))).as(variant).isTrue();
            }
        } finally {
            jdbc.update("UPDATE stop SET photos = ?::jsonb WHERE id = ?", before, stop);
            jdbc.update("DELETE FROM photo WHERE id IN (?, ?)", used, recent);
        }
    }

    @Test
    void keepsAPhotoWhileAnyTripUsesItEvenInTheTrashAndFreesItsQuotaOnce() {
        UUID uploader = account();
        UUID other = account();
        UUID source = trip(uploader);
        UUID photo = photo(source, Instant.now().minus(3, ChronoUnit.DAYS));
        jdbc.update("UPDATE photo SET owner_id = ? WHERE id = ?", uploader, photo);
        place(photo, source);
        UUID second = trip(other);
        place(photo, second);

        jdbc.update("UPDATE trip SET deleted_at = now() WHERE id = ?", source);
        sweeper.sweep();
        assertThat(exists(photo)).isTrue();

        // Donde se subió ya no está, pero otro viaje la usa: primero vivo y después en la papelera.
        jdbc.update("DELETE FROM trip WHERE id = ?", source);
        sweeper.sweep();
        assertThat(exists(photo)).isTrue();
        jdbc.update("UPDATE trip SET deleted_at = now() WHERE id = ?", second);
        sweeper.sweep();
        assertThat(exists(photo)).isTrue();
        assertThat(storage.exists(PhotoService.key(photo, "large"))).isTrue();
        assertThat(quota(uploader)).isEqualTo("3/300");

        jdbc.update("DELETE FROM trip WHERE id = ?", second);
        sweeper.sweep();
        sweeper.sweep();
        assertThat(exists(photo)).isFalse();
        assertThat(storage.exists(PhotoService.key(photo, "large"))).isFalse();
        assertThat(quota(uploader)).isEqualTo("2/200");
        assertThat(quota(other)).isEqualTo("3/300");
    }

    /** El borrado de la cuenta ya lo intentó y falló el almacén: aquí se reintenta, la use quien la use. */
    @Test
    void deletesThePhotosOfAnAccountThatNoLongerExistsEvenIfATripUsesThem() {
        UUID other = trip(account());
        UUID photo = photo(null, Instant.now().minus(3, ChronoUnit.DAYS));
        jdbc.update("UPDATE photo SET owner_id = ? WHERE id = ?", UUID.randomUUID(), photo);
        place(photo, other);

        sweeper.sweep();

        assertThat(exists(photo)).isFalse();
        assertThat(storage.exists(PhotoService.key(photo, "large"))).isFalse();
    }

    private UUID account() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, id + "@example.com");
        jdbc.update("INSERT INTO user_quota (user_id, photos_used, bytes_used) VALUES (?, 3, 300)", id);
        return id;
    }

    private String quota(UUID user) {
        return jdbc.queryForObject("SELECT photos_used || '/' || bytes_used FROM user_quota WHERE user_id = ?",
                String.class, user);
    }

    private UUID trip(UUID owner) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO trip (id, owner_id, slug, title, kind, visibility)
                VALUES (?, ?, ?, 'Viaje', 'JOURNEY', 'PRIVATE')""", id, owner, "t-" + id);
        return id;
    }

    private void place(UUID photo, UUID trip) {
        UUID chapter = UUID.randomUUID();
        jdbc.update("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (?, ?, 0, 'c', '#112233')",
                chapter, trip);
        jdbc.update("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start,
                    photos)
                VALUES (?, ?, ?, 0, 's', 'n', 't', 'ES', 'POINT(1 1)', 1, ?::jsonb)""", UUID.randomUUID(), trip,
                chapter, "[{\"src\":\"/media/" + photo + "/large\",\"width\":10,\"height\":10}]");
    }

    @Test
    void keepsPhotosWaitingInAProposalUntilItIsDiscarded() {
        UUID trip = jdbc.queryForObject("SELECT id FROM trip WHERE slug = 'islandia-2026'", UUID.class);
        UUID pending = photo(trip, Instant.now().minus(3, ChronoUnit.DAYS));
        UUID batch = UUID.randomUUID();
        jdbc.update("INSERT INTO stop_proposal_batch (id, trip_id, status) VALUES (?, ?, 'READY')", batch, trip);
        UUID proposal = proposal(batch, "PENDING", null, List.of(pending), List.of());
        try {
            sweeper.sweep();
            assertThat(exists(pending)).isTrue();

            jdbc.update("UPDATE stop_proposal SET status = 'DISCARDED' WHERE id = ?", proposal);
            sweeper.sweep();
            assertThat(exists(pending)).isFalse();
        } finally {
            jdbc.update("DELETE FROM stop_proposal_batch WHERE id = ?", batch);
        }
    }

    @Test
    void anAcceptedProposalKeepsOnlyThePhotosThatDidNotFitAndOnlyWhileItsStopExists() {
        UUID trip = jdbc.queryForObject("SELECT id FROM trip WHERE slug = 'islandia-2026'", UUID.class);
        Instant old = Instant.now().minus(3, ChronoUnit.DAYS);
        // Entró en la parada y luego se quitó en el editor: la parada ya no la usa y nada la retiene.
        UUID removed = photo(trip, old);
        // No cupo en la parada (más de 50).
        UUID leftOver = photo(trip, old);
        UUID chapter = jdbc.queryForObject("SELECT id FROM chapter WHERE trip_id = ? LIMIT 1", UUID.class, trip);
        UUID stop = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start)
                VALUES (?, ?, ?, 9999, 'barrido', 'Barrido', 'Barrido', 'IS', 'POINT(-21.9 64.1)', 1)""",
                stop, trip, chapter);
        UUID batch = UUID.randomUUID();
        jdbc.update("INSERT INTO stop_proposal_batch (id, trip_id, status) VALUES (?, ?, 'READY')", batch, trip);
        proposal(batch, "ACCEPTED", stop, List.of(removed, leftOver), List.of(leftOver));
        try {
            sweeper.sweep();
            assertThat(exists(removed)).isFalse();
            assertThat(exists(leftOver)).isTrue();

            // Se borra la parada: stop_id queda nulo y la sobrante ya no tiene a qué esperar.
            jdbc.update("DELETE FROM stop WHERE id = ?", stop);
            sweeper.sweep();
            assertThat(exists(leftOver)).isFalse();
        } finally {
            jdbc.update("DELETE FROM stop_proposal_batch WHERE id = ?", batch);
            jdbc.update("DELETE FROM stop WHERE id = ?", stop);
        }
    }

    private UUID proposal(UUID batch, String status, UUID stop, List<UUID> photos, List<UUID> unplaced) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO stop_proposal (id, batch_id, position, lat, lng, photo_ids, status, stop_id,
                                           unplaced_photo_ids)
                VALUES (?, ?, 0, 64.1, -21.9, ?::uuid[], ?, ?, ?::uuid[])""", id, batch,
                photos.stream().map(UUID::toString).toArray(String[]::new), status, stop,
                unplaced.stream().map(UUID::toString).toArray(String[]::new));
        return id;
    }
}
