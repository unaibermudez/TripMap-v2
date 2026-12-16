package com.unaibermudez.tripmap.jobs;

import java.sql.Timestamp;
import java.time.Instant;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

@Component
public class JobQueue {

    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    JobQueue(JdbcTemplate jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /**
     * Encola un trabajo en la transacción en curso: si el cambio que lo origina
     * se deshace, el trabajo tampoco existe.
     */
    public void enqueue(String type, Object payload) {
        jdbc.update("INSERT INTO job (type, payload) VALUES (?, ?::jsonb)", type, json.writeValueAsString(payload));
    }

    /** Como {@link #enqueue}, salvo que ya haya uno igual esperando. */
    public void enqueueIfAbsent(String type, Object payload) {
        String body = json.writeValueAsString(payload);
        jdbc.update("""
                INSERT INTO job (type, payload) SELECT ?, ?::jsonb
                WHERE NOT EXISTS (SELECT 1 FROM job WHERE type = ? AND payload = ?::jsonb AND status = 'PENDING')""",
                type, body, type, body);
    }

    /** Como {@link #enqueue}, pero no se hará antes de {@code runAfter}. */
    public void enqueueAt(String type, Object payload, Instant runAfter) {
        jdbc.update("INSERT INTO job (type, payload, run_after) VALUES (?, ?::jsonb, ?)", type,
                json.writeValueAsString(payload), Timestamp.from(runAfter));
    }
}
