package com.unaibermudez.tripmap.trips;

import java.util.Collection;
import java.util.HashSet;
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
}
