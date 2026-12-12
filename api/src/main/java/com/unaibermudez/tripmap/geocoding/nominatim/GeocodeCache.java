package com.unaibermudez.tripmap.geocoding.nominatim;

import com.unaibermudez.tripmap.geocoding.GeocodeResult;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** Caché permanente en la tabla {@code geocode_cache}. Una lista vacía también es un resultado. */
@Component
public class GeocodeCache {

    private static final TypeReference<List<GeocodeResult>> RESULTS = new TypeReference<>() {
    };

    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    GeocodeCache(JdbcTemplate jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public Optional<List<GeocodeResult>> find(String query, int limit) {
        return jdbc.query("SELECT results::text FROM geocode_cache WHERE query = ? AND result_limit = ?",
                (rs, n) -> json.readValue(rs.getString(1), RESULTS), query, limit).stream().findFirst();
    }

    public void put(String query, int limit, List<GeocodeResult> results) {
        jdbc.update("""
                INSERT INTO geocode_cache (query, result_limit, results) VALUES (?, ?, ?::jsonb)
                ON CONFLICT (query, result_limit) DO NOTHING""", query, limit, json.writeValueAsString(results));
    }
}
