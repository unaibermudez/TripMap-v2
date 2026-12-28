package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.jobs.JobQueue;
import com.unaibermudez.tripmap.trips.PhotoReferences;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@Import(TestcontainersConfiguration.class)
class PhotoVariantsBackfillTest {

    private static final UUID OWNER = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired
    private PhotoVariantsBackfill backfill;

    @Autowired
    private PhotoReferences references;

    @Autowired
    private PhotoProcessor processor;

    @Autowired
    private PhotoStorage storage;

    @Autowired
    private JobQueue jobs;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JsonMapper json;

    private UUID stop;
    private String stopPhotos;

    @BeforeEach
    void remember() {
        stop = jdbc.queryForObject("""
                SELECT s.id FROM stop s JOIN trip t ON t.id = s.trip_id WHERE t.slug = 'islandia-2026' LIMIT 1""",
                UUID.class);
        stopPhotos = jdbc.queryForObject("SELECT photos::text FROM stop WHERE id = ?", String.class, stop);
        jdbc.update("DELETE FROM job");
    }

    @AfterEach
    void restore() {
        jdbc.update("UPDATE stop SET photos = ?::jsonb WHERE id = ?", stopPhotos, stop);
        jdbc.update("DELETE FROM photo WHERE owner_id = ? AND bytes = 100", OWNER);
        jdbc.update("DELETE FROM job");
    }

    private static byte[] jpeg(int width, int height) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), "jpg", out);
        return out.toByteArray();
    }

    /** En una parada y sin fila en {@code photo}, como las de las semillas. */
    private void inStop(UUID... ids) {
        String photos = String.join(",", List.of(ids).stream()
                .map(id -> "{\"src\":\"/media/" + id + "/large\",\"width\":2048,\"height\":1536}").toList());
        jdbc.update("UPDATE stop SET photos = ?::jsonb WHERE id = ?", "[" + photos + "]", stop);
    }

    private boolean has(UUID id, String variant) {
        return storage.exists(PhotoService.key(id, variant));
    }

    /** Todas las tandas, sin esperar las pausas. Devuelve cuántas han sido. */
    private int run() {
        String payload = "{}";
        int batches = 0;
        while (payload != null) {
            backfill.handle(payload);
            batches++;
            payload = jdbc.query("DELETE FROM job WHERE type = 'media.variants' RETURNING payload::text",
                    (row, n) -> row.getString(1)).stream().findFirst().orElse(null);
        }
        return batches;
    }

    @Test
    void fillsSeedAndUploadedPhotosOnceAndGetsPastTheMissingAndBrokenOnes() throws Exception {
        byte[] large = jpeg(2048, 1536);
        UUID seed = UUID.randomUUID();
        UUID missing = UUID.randomUUID();
        UUID broken = UUID.randomUUID();
        UUID small = UUID.randomUUID();
        UUID uploaded = UUID.randomUUID();
        storage.put(PhotoService.key(seed, "large"), large);
        storage.put(PhotoService.key(broken, "large"), new byte[] { 1, 2, 3 });
        storage.put(PhotoService.key(small, "large"), jpeg(1000, 750));
        storage.put(PhotoService.key(uploaded, "large"), large);
        inStop(seed, missing, broken, small);
        jdbc.update("INSERT INTO photo (id, owner_id, width, height, bytes) VALUES (?, ?, 2048, 1536, 100)", uploaded,
                OWNER);

        assertThat(run()).isGreaterThan(1);

        for (UUID id : List.of(seed, uploaded)) {
            assertThat(has(id, "w800")).isTrue();
            assertThat(has(id, "w1200")).isTrue();
            assertThat(has(id, "thumb")).isFalse();
            assertThat(storage.get(PhotoService.key(id, "large"))).isEqualTo(large);
        }
        assertThat(has(small, "w800")).isTrue();
        assertThat(has(small, "w1200")).isFalse();
        assertThat(has(missing, "w800")).isFalse();
        assertThat(has(broken, "w800")).isFalse();

        // Repetirlo no toca lo que ya hay.
        storage.put(PhotoService.key(seed, "w800"), new byte[] { 7 });
        run();
        assertThat(storage.get(PhotoService.key(seed, "w800"))).containsExactly(7);
    }

    @Test
    void leavesNothingBehindIfThePhotoIsDeletedWhileItsVariantsAreBeingMade() throws Exception {
        UUID id = UUID.randomUUID();
        storage.put(PhotoService.key(id, "large"), jpeg(2048, 1536));
        inStop(id);
        // Otro borra la foto justo cuando el relleno va a escribir.
        PhotoStorage racing = new PhotoStorage() {
            @Override
            public void put(String key, byte[] jpeg) {
                PhotoService.deleteFiles(storage, id);
                storage.put(key, jpeg);
            }

            @Override
            public byte[] get(String key) {
                return storage.get(key);
            }

            @Override
            public boolean exists(String key) {
                return storage.exists(key);
            }

            @Override
            public void delete(String key) {
                storage.delete(key);
            }
        };
        var job = new PhotoVariantsBackfill(references, processor, racing, jobs, jdbc, json);
        String payload = "{}";
        while (payload != null) {
            job.handle(payload);
            payload = jdbc.query("DELETE FROM job WHERE type = 'media.variants' RETURNING payload::text",
                    (row, n) -> row.getString(1)).stream().findFirst().orElse(null);
        }

        for (String variant : List.of("large", "thumb", "w800", "w1200")) {
            assertThat(has(id, variant)).as(variant).isFalse();
        }
    }
}
