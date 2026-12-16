package com.unaibermudez.tripmap.jobs;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Coge un trabajo pendiente y lo hace. Varias instancias a la vez no se pisan. */
@Component
class JobWorker {

    static final int MAX_ATTEMPTS = 5;
    private static final Duration FIRST_RETRY = Duration.ofSeconds(30);
    private static final Logger log = LoggerFactory.getLogger(JobWorker.class);

    /**
     * Reclama en una sola sentencia: {@code SKIP LOCKED} reparte las filas entre
     * quienes preguntan a la vez. Un RUNNING de hace más de cinco minutos es de
     * un proceso que murió a medias y se vuelve a coger.
     */
    private static final String CLAIM = """
            UPDATE job SET status = 'RUNNING', attempts = attempts + 1, locked_at = now()
            WHERE id = (SELECT id FROM job
                        WHERE (status = 'PENDING' AND run_after <= now())
                           OR (status = 'RUNNING' AND locked_at < now() - interval '5 minutes')
                        ORDER BY run_after, id
                        FOR UPDATE SKIP LOCKED
                        LIMIT 1)
            RETURNING id, type, payload::text AS payload, attempts""";

    private record Job(long id, String type, String payload, int attempts) {
    }

    private final JdbcTemplate jdbc;
    private final Map<String, JobHandler> handlers;

    JobWorker(JdbcTemplate jdbc, List<JobHandler> handlers) {
        this.jdbc = jdbc;
        this.handlers = handlers.stream().collect(Collectors.toMap(JobHandler::type, Function.identity()));
    }

    /** Hace el siguiente trabajo que toque. {@code false} si no había ninguno. */
    boolean runNext() {
        List<Job> claimed = jdbc.query(CLAIM, (row, n) -> new Job(row.getLong("id"), row.getString("type"),
                row.getString("payload"), row.getInt("attempts")));
        if (claimed.isEmpty()) {
            return false;
        }
        Job job = claimed.getFirst();
        try {
            JobHandler handler = handlers.get(job.type());
            if (handler == null) {
                throw new IllegalStateException("Nadie atiende los trabajos de tipo " + job.type());
            }
            handler.handle(job.payload());
            jdbc.update("DELETE FROM job WHERE id = ?", job.id());
        } catch (Exception e) {
            fail(job, e);
        }
        return true;
    }

    private void fail(Job job, Exception e) {
        boolean dead = job.attempts() >= MAX_ATTEMPTS;
        // 30 s, 1 min, 2 min, 4 min.
        long delay = FIRST_RETRY.toSeconds() << Math.min(job.attempts() - 1, MAX_ATTEMPTS);
        jdbc.update("""
                UPDATE job SET status = ?, locked_at = NULL, last_error = left(?, 500),
                       run_after = now() + make_interval(secs => ?)
                WHERE id = ?""", dead ? "DEAD" : "PENDING", e.toString(), (double) delay, job.id());
        log.warn("Trabajo {} ({}) fallido, intento {}{}", job.id(), job.type(), job.attempts(),
                dead ? ": no se reintenta más" : "", e);
    }
}
