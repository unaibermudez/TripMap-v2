package com.unaibermudez.tripmap.media;

import com.unaibermudez.tripmap.platform.SpaIndex;
import com.unaibermudez.tripmap.trips.LegacyPhotos;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.core.io.Resource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Slice 5.6: pasa las fotos de Islandia de la carpeta pública de la SPA
 * ({@code /photos/islandia/...}, dentro del jar en {@code static/}) al almacén
 * de fotos, como si se hubieran subido: mismo {@link PhotoProcessor}, mismas
 * variantes y una fila en {@code photo} por cada una.
 * <p>
 * Corre sola tras cada arranque, en segundo plano para no retrasar el
 * healthcheck, y es idempotente: solo mira las fotos cuyo {@code src} sigue
 * siendo local. Cada foto sube sus ficheros y después, en su propia transacción
 * (viaje bloqueado, fila y documento), se da por migrada; un corte o un fallo deja
 * las demás hechas y la
 * que falló con su ruta antigua, que la SPA sigue sirviendo. No consume cuota:
 * el dueño es la cuenta del autor y no hay nadie que la pague.
 */
@Component
class IslandiaPhotoMigration {

    private static final Logger log = LoggerFactory.getLogger(IslandiaPhotoMigration.class);

    record Result(int migrated, int failed) {
    }

    private final LegacyPhotos legacy;
    private final SpaIndex spa;
    private final PhotoProcessor processor;
    private final PhotoStorage storage;
    private final PhotoProperties properties;
    private final Environment environment;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final boolean onStartup;

    IslandiaPhotoMigration(LegacyPhotos legacy, SpaIndex spa, PhotoProcessor processor, PhotoStorage storage,
            PhotoProperties properties, Environment environment, JdbcTemplate jdbc, TransactionTemplate tx,
            @Value("${tripmap.photos.migrate-islandia:true}") boolean onStartup) {
        this.legacy = legacy;
        this.spa = spa;
        this.processor = processor;
        this.storage = storage;
        this.properties = properties;
        this.environment = environment;
        this.jdbc = jdbc;
        this.tx = tx;
        this.onStartup = onStartup;
    }

    @EventListener(ApplicationReadyEvent.class)
    void onReady() {
        if (!onStartup) {
            return;
        }
        Thread.ofVirtual().name("islandia-photos").start(() -> {
            try {
                migrate();
            } catch (RuntimeException e) {
                log.error("La migración de las fotos de Islandia ha fallado; se reintenta en el próximo arranque", e);
            }
        });
    }

    Result migrate() {
        // Sin bucket en producción las fotos irían a /tmp del contenedor y se perderían al reiniciar,
        // con el documento ya apuntando a ellas.
        if ((properties.bucket() == null || properties.bucket().isBlank())
                && environment.acceptsProfiles(Profiles.of("prod"))) {
            log.warn("Fotos de Islandia sin migrar: en producción hace falta tripmap.photos.bucket");
            return new Result(0, 0);
        }
        LegacyPhotos.LegacyTrip trip = legacy.find().orElse(null);
        if (trip == null || trip.srcs().isEmpty()) {
            return new Result(0, 0);
        }
        int migrated = 0;
        int failed = 0;
        for (String src : trip.srcs()) {
            try {
                if (migrate(trip, src)) {
                    migrated++;
                }
            } catch (RuntimeException e) {
                failed++;
                log.warn("Foto de Islandia {} sin migrar: {}", src, e.toString());
            }
        }
        log.info("Fotos de Islandia: {} migradas al almacén, {} con error (siguen en la ruta antigua)", migrated,
                failed);
        return new Result(migrated, failed);
    }

    private boolean migrate(LegacyPhotos.LegacyTrip trip, String src) {
        Resource original = spa.file(src.substring(1))
                .orElseThrow(() -> new IllegalStateException("no está entre los ficheros de la SPA"));
        byte[] bytes;
        try {
            bytes = original.getContentAsByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("no se puede leer", e);
        }
        PhotoProcessor.Processed photo = processor.process(bytes);
        UUID id = id(trip.tripId(), src);
        long size = photo.large().length + photo.thumb().length;
        // Los ficheros, antes de bloquear el viaje: subirlos no frena un PUT de su dueño. Con el id
        // determinista, si la transacción no llega al commit el siguiente intento pisa los mismos.
        storage.put(PhotoService.key(id, "large"), photo.large());
        storage.put(PhotoService.key(id, "thumb"), photo.thumb());
        Boolean done = tx.execute(status -> {
            if (!legacy.replace(trip.tripId(), src, "/media/" + id + "/large", photo.width(), photo.height())) {
                return false;
            }
            jdbc.update("""
                    INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, taken_at, gps_lat, gps_lng)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING""", id, trip.tripId(),
                    trip.ownerId(), photo.width(), photo.height(), size, photo.takenAt(), photo.lat(), photo.lng());
            return true;
        });
        return Boolean.TRUE.equals(done);
    }

    /**
     * Con el viaje dentro: si Islandia se borra y se vuelve a sembrar, sus fotos
     * no comparten id con las filas huérfanas del viaje anterior, que el
     * barrido borrará con sus ficheros.
     */
    static UUID id(UUID tripId, String src) {
        return UUID.nameUUIDFromBytes((tripId + src).getBytes(StandardCharsets.UTF_8));
    }
}
