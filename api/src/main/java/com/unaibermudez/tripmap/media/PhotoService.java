package com.unaibermudez.tripmap.media;

import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.platform.QuotaService;
import com.unaibermudez.tripmap.trips.SharedTrips;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class PhotoService {

    /** {@code src} es la foto grande, lista para el documento del itinerario. */
    record UploadedPhoto(UUID id, String src, int width, int height) {
    }

    /**
     * Todos los ficheros de una foto. {@code large} va la primera: se borra antes que las demás, y
     * el relleno cuenta con ello para saber si la foto desapareció mientras las generaba.
     */
    static final List<String> VARIANTS = List.of("large", "thumb", "w800", "w1200");

    private final SharedTrips trips;
    private final PhotoProcessor processor;
    private final PhotoStorage storage;
    private final QuotaService quota;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;

    PhotoService(SharedTrips trips, PhotoProcessor processor, PhotoStorage storage, QuotaService quota,
            JdbcTemplate jdbc, TransactionTemplate tx) {
        this.trips = trips;
        this.processor = processor;
        this.storage = storage;
        this.quota = quota;
        this.jdbc = jdbc;
        this.tx = tx;
    }

    UploadedPhoto upload(UUID tripId, byte[] original) {
        // Antes de gastar CPU: 404 o 403 si el viaje no es tuyo o falta verificar el email.
        trips.requirePhotoUpload(tripId);
        PhotoProcessor.Processed photo = processor.process(original);
        UUID id = UUID.randomUUID();
        UUID owner = CurrentUser.id();
        long bytes = photo.large().length + photo.thumb().length;
        // La fila y la cuota van juntas; si el almacén falla, se deshacen.
        AtomicBoolean writing = new AtomicBoolean();
        try {
            tx.executeWithoutResult(status -> {
                quota.reserve(owner, QuotaService.Resource.PHOTOS, 1);
                quota.reserve(owner, QuotaService.Resource.BYTES, bytes);
                jdbc.update("""
                        INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, taken_at, gps_lat, gps_lng)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""", id, tripId, owner, photo.width(), photo.height(),
                        bytes, photo.takenAt(), photo.lat(), photo.lng());
                writing.set(true);
                storage.put(key(id, "large"), photo.large());
                storage.put(key(id, "thumb"), photo.thumb());
                photo.variants().forEach((variant, jpeg) -> storage.put(key(id, variant), jpeg));
            });
        } catch (RuntimeException e) {
            // Sin fila nadie volvería a por lo que sí se llegó a escribir.
            if (writing.get()) {
                try {
                    deleteFiles(storage, id);
                } catch (RuntimeException cleanup) {
                    e.addSuppressed(cleanup);
                }
            }
            throw e;
        }
        return new UploadedPhoto(id, "/media/" + id + "/large", photo.width(), photo.height());
    }

    static void deleteFiles(PhotoStorage storage, UUID id) {
        VARIANTS.forEach(variant -> storage.delete(key(id, variant)));
    }

    static String key(UUID id, String variant) {
        return "photos/" + id + "/" + variant + ".jpg";
    }
}
