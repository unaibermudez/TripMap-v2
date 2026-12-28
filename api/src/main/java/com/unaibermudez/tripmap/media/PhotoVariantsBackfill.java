package com.unaibermudez.tripmap.media;

import com.unaibermudez.tripmap.jobs.JobHandler;
import com.unaibermudez.tripmap.jobs.JobQueue;
import com.unaibermudez.tripmap.trips.PhotoReferences;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Genera las intermedias de las fotos anteriores a ellas, desde la grande. Recorre las de las
 * paradas (las de las semillas no tienen fila) y las de la tabla {@code photo}. Cada trabajo hace
 * una tanda y encola la siguiente para dentro de un rato, así que no acapara la cola. Solo crea
 * ficheros que faltan: se puede repetir las veces que haga falta.
 */
@Component
class PhotoVariantsBackfill implements JobHandler {

    static final String TYPE = "media.variants";
    static final int BATCH = 5;
    private static final long PAUSE_SECONDS = 10;
    private static final Logger log = LoggerFactory.getLogger(PhotoVariantsBackfill.class);

    /** Por dónde va y la cuenta acumulada, en fotos. Un trabajo nuevo se encola con {@code {}}. */
    record Progress(UUID after, Integer done, Integer skipped, Integer failed) {

        Progress {
            after = after == null ? new UUID(0, 0) : after;
            done = done == null ? 0 : done;
            skipped = skipped == null ? 0 : skipped;
            failed = failed == null ? 0 : failed;
        }
    }

    private final PhotoReferences references;
    private final PhotoProcessor processor;
    private final PhotoStorage storage;
    private final JobQueue jobs;
    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    PhotoVariantsBackfill(PhotoReferences references, PhotoProcessor processor, PhotoStorage storage, JobQueue jobs,
            JdbcTemplate jdbc, JsonMapper json) {
        this.references = references;
        this.processor = processor;
        this.storage = storage;
        this.jobs = jobs;
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    public String type() {
        return TYPE;
    }

    @Override
    public void handle(String payload) {
        Progress progress = json.readValue(payload, Progress.class);
        List<UUID> batch = next(progress.after());
        int done = progress.done();
        int skipped = progress.skipped();
        int failed = progress.failed();
        for (UUID id : batch) {
            try {
                if (fill(id)) {
                    done++;
                } else {
                    skipped++;
                }
            } catch (RuntimeException e) {
                failed++;
                log.warn("Variantes de la foto {}: no se han podido generar", id, e);
            }
        }
        boolean more = batch.size() == BATCH;
        log.info("Relleno de variantes{}: {} hechas, {} saltadas, {} fallidas", more ? "" : " terminado", done,
                skipped, failed);
        if (more) {
            jobs.enqueueAt(TYPE, new Progress(batch.getLast(), done, skipped, failed),
                    Instant.now().plusSeconds(PAUSE_SECONDS));
        }
    }

    private List<UUID> next(UUID after) {
        // El orden de Postgres es el del texto; `UUID.compareTo` compara con signo y no coincide.
        var ids = new TreeSet<UUID>(Comparator.comparing(UUID::toString));
        ids.addAll(references.referencedAfter(after, BATCH));
        ids.addAll(jdbc.queryForList("SELECT id FROM photo WHERE id > ? ORDER BY id LIMIT ?", UUID.class, after,
                BATCH));
        return ids.stream().limit(BATCH).toList();
    }

    /** {@code false} si no había nada que generar. */
    private boolean fill(UUID id) {
        if (storage.exists(PhotoService.key(id, "w800")) && storage.exists(PhotoService.key(id, "w1200"))) {
            return false;
        }
        String large = PhotoService.key(id, "large");
        Map<String, byte[]> variants = processor.variants(storage.get(large));
        variants.keySet().removeIf(variant -> storage.exists(PhotoService.key(id, variant)));
        if (variants.isEmpty()) {
            return false;
        }
        try {
            variants.forEach((variant, jpeg) -> storage.put(PhotoService.key(id, variant), jpeg));
        } finally {
            // Si entretanto se ha borrado la foto (cuenta o barrido), lo recién escrito sobra.
            if (!storage.exists(large)) {
                variants.keySet().forEach(variant -> storage.delete(PhotoService.key(id, variant)));
            }
        }
        return true;
    }
}
