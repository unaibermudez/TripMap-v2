package com.unaibermudez.tripmap.geocoding.nominatim;

import com.unaibermudez.tripmap.geocoding.GeocodeResult;
import com.unaibermudez.tripmap.geocoding.GeocodingProperties;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Caché en la tabla {@code geocode_cache}, con la consulta normalizada como clave. Guarda siempre el
 * máximo de resultados; quien consulta recorta. Una lista vacía también es un resultado. Las entradas
 * más viejas que {@code tripmap.geocoding.cache-ttl} se purgan al insertar.
 */
@Component
public class GeocodeCache {

    private static final TypeReference<List<GeocodeResult>> RESULTS = new TypeReference<>() {
    };

    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    private final Duration ttl;

    GeocodeCache(JdbcTemplate jdbc, JsonMapper json, GeocodingProperties properties) {
        this.jdbc = jdbc;
        this.json = json;
        this.ttl = properties.cacheTtl();
    }

    public Optional<List<GeocodeResult>> find(String query) {
        return jdbc.query("SELECT results::text FROM geocode_cache WHERE query = ? AND created_at > now() - ?::interval",
                (rs, n) -> json.readValue(rs.getString(1), RESULTS), query, interval()).stream().findFirst();
    }

    public void put(String query, List<GeocodeResult> results) {
        purge();
        // Si había una entrada caducada que aún no se purgó, se sustituye.
        jdbc.update("""
                INSERT INTO geocode_cache (query, results) VALUES (?, ?::jsonb)
                ON CONFLICT (query) DO UPDATE SET results = EXCLUDED.results, created_at = now()""",
                query, json.writeValueAsString(results));
    }

    /** Borra las entradas de más de {@code cache-ttl}; devuelve cuántas. */
    public int purge() {
        return jdbc.update("DELETE FROM geocode_cache WHERE created_at < now() - ?::interval", interval());
    }

    private String interval() {
        return ttl.toSeconds() + " seconds";
    }
}
