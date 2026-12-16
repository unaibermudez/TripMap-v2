package com.unaibermudez.tripmap.jobs;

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
}
