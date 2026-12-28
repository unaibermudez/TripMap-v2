package com.unaibermudez.tripmap.trips;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Qué fotos subidas siguen apareciendo en el itinerario de algún viaje. */
@Service
public class PhotoReferences {

    private final JdbcTemplate jdbc;

    PhotoReferences(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Los ids de {@code photoIds} cuyo {@code src} (/media/{id}/...) está en alguna parada. */
    public Set<UUID> referencedAmong(Collection<UUID> photoIds) {
        if (photoIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList("""
                SELECT p.id FROM unnest(?::uuid[]) AS p(id)
                WHERE EXISTS (SELECT 1 FROM stop s WHERE position('/media/' || p.id::text || '/' IN s.photos::text) > 0)""",
                UUID.class, (Object) photoIds.stream().map(UUID::toString).toArray(String[]::new)));
    }

    /** Los ids de las fotos de las paradas (tengan fila o no) posteriores a {@code after}, en orden. */
    public List<UUID> referencedAfter(UUID after, int limit) {
        return jdbc.queryForList("""
                SELECT DISTINCT r.id FROM (
                    SELECT substring(p->>'src' FROM '^/media/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/large$')::uuid AS id
                    FROM stop s, jsonb_array_elements(s.photos) AS p) r
                WHERE r.id > ? ORDER BY r.id LIMIT ?""", UUID.class, after, limit);
    }
}
