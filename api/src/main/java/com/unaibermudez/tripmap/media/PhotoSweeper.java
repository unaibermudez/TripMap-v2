package com.unaibermudez.tripmap.media;

import com.unaibermudez.tripmap.ingest.ProposalPhotos;
import com.unaibermudez.tripmap.platform.QuotaService;
import com.unaibermudez.tripmap.trips.PhotoReferences;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Borra las fotos que ningún viaje usa: las que se quitaron del itinerario, las
 * que se subieron y no se guardaron y las de viajes borrados. Espera un día antes
 * de tocar una foto, para no llevarse la de alguien que aún está editando.
 * Una foto que usa otro viaje, aunque sea desde la papelera, se queda cuando se borra el viaje en que se subió, y
 * sigue contando en la cuota de quien la subió hasta que se borra.
 */
@Component
@ConditionalOnProperty(name = "tripmap.photos.sweep", havingValue = "true", matchIfMissing = true)
class PhotoSweeper {

    private static final int BATCH = 200;
    private static final Logger log = LoggerFactory.getLogger(PhotoSweeper.class);

    private record Candidate(UUID id, UUID ownerId, boolean ownerExists, long bytes) {
    }

    private final JdbcTemplate jdbc;
    private final PhotoReferences references;
    private final ProposalPhotos proposals;
    private final PhotoStorage storage;
    private final QuotaService quota;
    private final TransactionTemplate tx;

    PhotoSweeper(JdbcTemplate jdbc, PhotoReferences references, ProposalPhotos proposals, PhotoStorage storage,
            QuotaService quota, TransactionTemplate tx) {
        this.jdbc = jdbc;
        this.references = references;
        this.proposals = proposals;
        this.storage = storage;
        this.quota = quota;
        this.tx = tx;
    }

    @Scheduled(initialDelayString = "PT10M", fixedDelayString = "PT6H")
    void scheduled() {
        sweep();
    }

    /** Devuelve cuántas fotos ha borrado. */
    int sweep() {
        int deleted = 0;
        UUID after = new UUID(0, 0);
        List<Candidate> batch;
        do {
            UUID cursor = after;
            batch = jdbc.query("""
                    SELECT id, owner_id, bytes, EXISTS (SELECT 1 FROM app_user u WHERE u.id = owner_id) AS owner_exists
                    FROM photo
                    WHERE created_at < now() - interval '1 day' AND id > ? ORDER BY id LIMIT ?""",
                    (row, n) -> new Candidate(row.getObject("id", UUID.class), row.getObject("owner_id", UUID.class),
                            row.getBoolean("owner_exists"), row.getLong("bytes")),
                    cursor, BATCH);
            // Las de una cuenta borrada no se conservan aunque se usen: están aquí porque falló AccountPhotos.
            List<UUID> owned = batch.stream().filter(Candidate::ownerExists).map(Candidate::id).toList();
            // En una parada o esperando en una propuesta (pendiente, o aceptada pero sin sitio en la parada).
            Set<UUID> used = new HashSet<>(references.referencedAmong(owned));
            used.addAll(proposals.retainedAmong(owned));
            List<Candidate> unused = new ArrayList<>(batch.stream().filter(c -> !used.contains(c.id())).toList());
            for (Candidate photo : unused) {
                if (delete(photo)) {
                    deleted++;
                }
            }
            if (!batch.isEmpty()) {
                after = batch.getLast().id();
            }
        } while (batch.size() == BATCH);
        if (deleted > 0) {
            log.info("Barrido de fotos: {} borradas", deleted);
        }
        return deleted;
    }

    /** Primero los ficheros: si fallan, la fila se queda y se reintenta en el siguiente barrido. */
    private boolean delete(Candidate photo) {
        try {
            PhotoService.deleteFiles(storage, photo.id());
        } catch (RuntimeException e) {
            log.warn("No se han podido borrar los ficheros de la foto {}", photo.id(), e);
            return false;
        }
        tx.executeWithoutResult(status -> {
            // La cuenta primero, como al borrarla; y solo quien borra la fila devuelve la cuota.
            jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR KEY SHARE", photo.ownerId());
            if (jdbc.update("DELETE FROM photo WHERE id = ?", photo.id()) == 1) {
                quota.release(photo.ownerId(), QuotaService.Resource.PHOTOS, 1);
                quota.release(photo.ownerId(), QuotaService.Resource.BYTES, photo.bytes());
            }
        });
        return true;
    }
}
