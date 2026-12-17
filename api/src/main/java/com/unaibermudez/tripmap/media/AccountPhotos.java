package com.unaibermudez.tripmap.media;

import com.unaibermudez.tripmap.identity.AccountDataContributor;
import com.unaibermudez.tripmap.identity.AccountDeleted;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Las fotos de una persona: las aporta a su exportación (con la fecha y la posición del original, que
 * son suyas) y, al borrar la cuenta, borra sus ficheros sin esperar al barrido.
 */
@Component
class AccountPhotos implements AccountDataContributor {

    private static final Logger log = LoggerFactory.getLogger(AccountPhotos.class);

    private final JdbcTemplate jdbc;
    private final PhotoStorage storage;

    AccountPhotos(JdbcTemplate jdbc, PhotoStorage storage) {
        this.jdbc = jdbc;
        this.storage = storage;
    }

    @Override
    public String section() {
        return "photos";
    }

    @Override
    public Object export(UUID userId) {
        return jdbc.queryForList("""
                SELECT id, trip_id AS "tripId", width, height, bytes, taken_at AS "takenAt",
                       gps_lat AS "gpsLat", gps_lng AS "gpsLng", created_at AS "createdAt"
                FROM photo WHERE owner_id = ? ORDER BY created_at, id""", userId);
    }

    /**
     * Sus filas ya no tienen viaje (la FK las dejó en {@code NULL}). Si un fichero no se puede borrar, su
     * fila se queda y el barrido lo reintenta.
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onAccountDeleted(AccountDeleted event) {
        List<UUID> ids = jdbc.queryForList("SELECT id FROM photo WHERE owner_id = ?", UUID.class, event.userId());
        for (UUID id : ids) {
            try {
                storage.delete(PhotoService.key(id, "large"));
                storage.delete(PhotoService.key(id, "thumb"));
                jdbc.update("DELETE FROM photo WHERE id = ?", id);
            } catch (RuntimeException e) {
                log.warn("No se han podido borrar los ficheros de la foto {} de una cuenta borrada", id, e);
            }
        }
    }
}
