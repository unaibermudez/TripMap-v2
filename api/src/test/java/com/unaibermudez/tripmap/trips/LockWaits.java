package com.unaibermudez.tripmap.trips;

import java.util.concurrent.Future;
import org.awaitility.Awaitility;
import org.springframework.jdbc.core.JdbcTemplate;

/** Coordina los tests de concurrencia por los bloqueos de Postgres, desde la transacción que los tiene. */
public final class LockWaits {

    private LockWaits() {
    }

    /** Hasta que {@code work} acabe o haya {@code count} conexiones esperando, directa o indirectamente, a esta. */
    public static void untilDoneOrWaiting(JdbcTemplate jdbc, Future<?> work, int count) {
        Awaitility.await().pollInSameThread().until(() -> work.isDone() || waiting(jdbc) >= count);
    }

    private static int waiting(JdbcTemplate jdbc) {
        return jdbc.queryForObject("""
                WITH RECURSIVE blocked AS (
                    SELECT DISTINCT pid, pg_blocking_pids(pid) AS blockers FROM pg_locks WHERE NOT granted),
                queue (pid) AS (
                    SELECT pg_backend_pid()
                    UNION
                    SELECT b.pid FROM blocked b JOIN queue q ON q.pid = ANY (b.blockers))
                SELECT count(*) - 1 FROM queue""", Integer.class);
    }
}
