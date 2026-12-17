package com.unaibermudez.tripmap.geocoding.nominatim;

import com.unaibermudez.tripmap.geocoding.GeocodingProperties;
import com.unaibermudez.tripmap.geocoding.ReversePlace;
import java.time.Duration;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Caché de la geocodificación inversa en {@code reverse_geocode_cache}. La clave es la celda de 0,001 grados
 * (111 m de alto; 49 m de ancho a 64 N, 111 m en el ecuador): fotos de una misma visita comparten
 * celda y resultado. Una celda sin lugar también se guarda (nombre nulo).
 */
@Component
public class ReverseGeocodeCache {

    /** Entrada de la caché: {@code place} vacío es «Nominatim no conoce nada aquí». */
    public record Entry(Optional<ReversePlace> place) {
    }

    private final JdbcTemplate jdbc;
    private final Duration ttl;

    ReverseGeocodeCache(JdbcTemplate jdbc, GeocodingProperties properties) {
        this.jdbc = jdbc;
        this.ttl = properties.cacheTtl();
    }

    public Optional<Entry> find(int latCell, int lngCell) {
        return jdbc.query("""
                SELECT name, country FROM reverse_geocode_cache
                WHERE lat_cell = ? AND lng_cell = ? AND created_at > now() - ?::interval""",
                (rs, n) -> {
                    String name = rs.getString(1);
                    return new Entry(name == null ? Optional.empty()
                            : Optional.of(new ReversePlace(name, rs.getString(2))));
                },
                latCell, lngCell, ttl.toSeconds() + " seconds").stream().findFirst();
    }

    public void put(int latCell, int lngCell, Optional<ReversePlace> place) {
        jdbc.update("DELETE FROM reverse_geocode_cache WHERE created_at < now() - ?::interval",
                ttl.toSeconds() + " seconds");
        jdbc.update("""
                INSERT INTO reverse_geocode_cache (lat_cell, lng_cell, name, country) VALUES (?, ?, ?, ?)
                ON CONFLICT (lat_cell, lng_cell)
                DO UPDATE SET name = EXCLUDED.name, country = EXCLUDED.country, created_at = now()""",
                latCell, lngCell, place.map(ReversePlace::name).orElse(null),
                place.map(ReversePlace::country).orElse(null));
    }
}
