package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.doThrow;

import com.drew.imaging.ImageMetadataReader;
import com.drew.metadata.Metadata;
import com.drew.metadata.exif.ExifIFD0Directory;
import com.drew.metadata.exif.GpsDirectory;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.trips.LegacyPhotos;
import com.unaibermudez.tripmap.trips.PhotoReferences;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/**
 * La migración del slice 5.6 contra el viaje de Islandia sembrado, con los
 * originales de verdad ({@code web/public/photos/islandia}) servidos desde una
 * carpeta temporal como si fuera la SPA. El contexto es propio (por la
 * carpeta), así que la base también: lo que cambia aquí no lo ve otro test.
 */
@SpringBootTest(properties = "tripmap.photos.sweep=true")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class IslandiaPhotoMigrationTest {

    private static final Path ORIGINALS = Path.of("../web/public/photos/islandia");
    private static final Path DIST = createDist();

    @DynamicPropertySource
    static void dist(DynamicPropertyRegistry registry) {
        registry.add("tripmap.web.dist", DIST::toString);
    }

    @Autowired
    private IslandiaPhotoMigration migration;

    @Autowired
    private LegacyPhotos legacy;

    @Autowired
    private PhotoReferences references;

    @MockitoSpyBean
    private PhotoStorage storage;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private PhotoSweeper sweeper;

    @Autowired
    private ApplicationContext context;

    private static Path createDist() {
        try {
            return Files.createTempDirectory("tripmap-dist");
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private UUID idOf(String src) {
        return IslandiaPhotoMigration.id(tripId(), src);
    }

    private static Path target(String src) {
        return DIST.resolve(src.substring(1));
    }

    private static void copyOriginal(String src) throws IOException {
        Files.copy(ORIGINALS.resolve(src.substring(src.lastIndexOf('/') + 1)), target(src),
                java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    }

    /** Un JPEG con un EXIF que solo lleva posición: 64°9'N, 21°56'W. */
    private static byte[] withGps() throws IOException {
        ByteArrayOutputStream plain = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB), "jpg", plain);
        byte[] jpeg = plain.toByteArray();
        ByteBuffer tiff = ByteBuffer.allocate(128);
        tiff.put("MM".getBytes(StandardCharsets.US_ASCII)).putShort((short) 42).putInt(8);
        // IFD0: solo el puntero al IFD del GPS, en el 26.
        tiff.putShort((short) 1).putShort((short) 0x8825).putShort((short) 4).putInt(1).putInt(26).putInt(0);
        // IFD del GPS: referencias y grados, minutos y segundos en racionales desde el 80.
        tiff.putShort((short) 4);
        tiff.putShort((short) 1).putShort((short) 2).putInt(2).put(new byte[] { 'N', 0, 0, 0 });
        tiff.putShort((short) 2).putShort((short) 5).putInt(3).putInt(80);
        tiff.putShort((short) 3).putShort((short) 2).putInt(2).put(new byte[] { 'W', 0, 0, 0 });
        tiff.putShort((short) 4).putShort((short) 5).putInt(3).putInt(104);
        tiff.putInt(0);
        for (int value : new int[] { 64, 9, 0, 21, 56, 0 }) {
            tiff.putInt(value).putInt(1);
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, 2);
        int length = 2 + 6 + tiff.capacity();
        out.write(new byte[] { (byte) 0xFF, (byte) 0xE1, (byte) (length >> 8), (byte) length });
        out.write("Exif\0\0".getBytes(StandardCharsets.US_ASCII));
        out.write(tiff.array());
        out.write(jpeg, 2, jpeg.length - 2);
        return out.toByteArray();
    }

    private static Metadata metadata(byte[] file) throws Exception {
        return ImageMetadataReader.readMetadata(new ByteArrayInputStream(file));
    }

    private UUID tripId() {
        return jdbc.queryForObject("SELECT id FROM trip WHERE slug = ?", UUID.class, LegacyPhotos.SLUG);
    }

    private long version() {
        return jdbc.queryForObject("SELECT version FROM trip WHERE slug = ?", Long.class, LegacyPhotos.SLUG);
    }

    private int photoRows() {
        return jdbc.queryForObject("SELECT count(*) FROM photo WHERE trip_id = ?", Integer.class, tripId());
    }

    /** Todo lo de cada foto salvo src y medidas, en el orden del itinerario. */
    private List<Map<String, Object>> captionsInOrder() {
        return jdbc.queryForList("""
                SELECT s.id AS stop, p.n, p.photo->>'caption' AS caption, p.photo->>'date' AS date,
                       p.photo->>'focus' AS focus
                FROM stop s CROSS JOIN LATERAL jsonb_array_elements(s.photos) WITH ORDINALITY AS p(photo, n)
                WHERE s.trip_id = ? ORDER BY s.position, p.n""", tripId());
    }

    private List<String> srcs() {
        return jdbc.queryForList("""
                SELECT p->>'src' FROM stop s CROSS JOIN LATERAL jsonb_array_elements(s.photos) AS p
                WHERE s.trip_id = ?""", String.class, tripId());
    }

    @Test
    void migratesResumesAfterFailuresAndThenDoesNothing() throws Exception {
        List<String> all = legacy.find().orElseThrow().srcs();
        assertThat(all).hasSize(45);
        String gps = all.get(0);
        String missing = all.get(1);
        String corrupt = all.get(2);
        String storageDown = all.get(3);
        Files.createDirectories(target(gps).getParent());
        for (String src : all.subList(4, all.size())) {
            copyOriginal(src);
        }
        byte[] gpsOriginal = withGps();
        assertThat(metadata(gpsOriginal).getFirstDirectoryOfType(GpsDirectory.class).getGeoLocation()).isNotNull();
        Files.write(target(gps), gpsOriginal);
        Files.write(target(corrupt), new byte[] { 1, 2, 3 });
        copyOriginal(storageDown);
        // El almacén falla al guardar la miniatura de una foto: la grande ya está escrita (un corte a mitad).
        doThrow(new IllegalStateException("S3 caído")).doCallRealMethod().when(storage)
                .put(eq(PhotoService.key(idOf(storageDown), "thumb")), any());
        long before = version();
        List<Map<String, Object>> captions = captionsInOrder();

        assertThat(migration.migrate()).isEqualTo(new IslandiaPhotoMigration.Result(42, 3));

        assertThat(legacy.find().orElseThrow().srcs()).containsExactlyInAnyOrder(missing, corrupt, storageDown);
        assertThat(photoRows()).isEqualTo(42);
        assertThat(version()).isEqualTo(before + 42);
        assertThat(captionsInOrder()).isEqualTo(captions);
        assertThat(srcs()).contains("/media/" + idOf(gps) + "/large").doesNotContain(gps);

        // Fecha y GPS del original van a columnas privadas, como en una subida; los ficheros, sin nada.
        Map<String, Object> row = jdbc.queryForMap("SELECT owner_id, gps_lat, gps_lng FROM photo WHERE id = ?",
                idOf(gps));
        assertThat(row.get("owner_id")).isEqualTo(UUID.fromString("00000000-0000-0000-0000-000000000001"));
        assertThat((Double) row.get("gps_lat")).isCloseTo(64.15, org.assertj.core.data.Offset.offset(0.001));
        for (String variant : List.of("large", "thumb")) {
            Metadata stored = metadata(storage.get(PhotoService.key(idOf(gps), variant)));
            assertThat(stored.getFirstDirectoryOfType(GpsDirectory.class)).isNull();
            assertThat(stored.getFirstDirectoryOfType(ExifIFD0Directory.class)).isNull();
        }
        var large = ImageIO.read(new ByteArrayInputStream(storage.get(PhotoService.key(idOf(all.get(5)), "large"))));
        var thumb = ImageIO.read(new ByteArrayInputStream(storage.get(PhotoService.key(idOf(all.get(5)), "thumb"))));
        assertThat(Math.max(large.getWidth(), large.getHeight())).isLessThanOrEqualTo(PhotoProcessor.LARGE);
        assertThat(Math.max(thumb.getWidth(), thumb.getHeight())).isEqualTo(PhotoProcessor.THUMB);

        // El visor público las recibe por /media, sin coordenadas de las fotos.
        var trip = mvc.get().uri("/api/v1/public/trips/{slug}", LegacyPhotos.SLUG).exchange().getResponse();
        assertThat(trip.getStatus()).isEqualTo(200);
        assertThat(trip.getContentAsString()).contains("/media/" + idOf(gps) + "/large").doesNotContain("gps")
                .doesNotContain("takenAt");
        assertThat(mvc.get().uri("/media/{id}/thumb", idOf(all.get(5))).exchange().getResponse().getStatus())
                .isEqualTo(200);

        // El siguiente arranque termina lo que falló, sin duplicar nada.
        copyOriginal(missing);
        copyOriginal(corrupt);
        assertThat(migration.migrate()).isEqualTo(new IslandiaPhotoMigration.Result(3, 0));
        assertThat(legacy.find().orElseThrow().srcs()).isEmpty();
        assertThat(photoRows()).isEqualTo(45);
        assertThat(captionsInOrder()).isEqualTo(captions);
        Set<UUID> ids = new HashSet<>();
        for (String src : srcs()) {
            assertThat(src).matches("/media/[0-9a-f-]{36}/large");
            ids.add(UUID.fromString(src.substring(7, 43)));
        }
        assertThat(ids).hasSize(45);
        // Las usa el viaje: el barrido no las toca.
        assertThat(references.referencedAmong(ids)).isEqualTo(ids);

        long after = version();
        assertThat(migration.migrate()).isEqualTo(new IslandiaPhotoMigration.Result(0, 0));
        assertThat(version()).isEqualTo(after);
        assertThat(photoRows()).isEqualTo(45);

        // Islandia se borra y se vuelve a sembrar: sus fotos nuevas no chocan con las huérfanas, y el
        // barrido se lleva estas sin tocar los ficheros del viaje nuevo.
        jdbc.update("DELETE FROM trip WHERE slug = ?", LegacyPhotos.SLUG);
        jdbc.update("UPDATE photo SET created_at = now() - interval '2 days' WHERE trip_id IS NULL");
        context.getBean("tripSeeder", ApplicationRunner.class).run(new DefaultApplicationArguments());
        assertThat(migration.migrate()).isEqualTo(new IslandiaPhotoMigration.Result(45, 0));
        assertThat(Set.copyOf(ids)).doesNotContain(idOf(gps));
        assertThat(sweeper.sweep()).isEqualTo(45);
        assertThat(photoRows()).isEqualTo(45);
        for (String src : srcs()) {
            UUID id = UUID.fromString(src.substring(7, 43));
            assertThat(storage.get(PhotoService.key(id, "large"))).isNotEmpty();
            assertThat(storage.get(PhotoService.key(id, "thumb"))).isNotEmpty();
        }
    }
}
