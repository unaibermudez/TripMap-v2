package com.unaibermudez.tripmap.trips;

import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Qué fotos subidas siguen apareciendo en el itinerario de algún viaje. */
@Service
public class PhotoReferences {

    private static final Pattern SRC = Pattern.compile("/media/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/large");
    private static final Pattern SRC_WITH_QUERY = Pattern.compile("(" + SRC.pattern() + ")\\?.*", Pattern.DOTALL);

    private final JdbcTemplate jdbc;

    PhotoReferences(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** El id de la foto de un {@code src} como se guarda ({@code /media/<id>/large}); vacío si no es una subida. */
    public static Optional<UUID> idOf(String src) {
        Matcher matcher = SRC.matcher(src);
        return matcher.matches() ? Optional.of(UUID.fromString(matcher.group(1))) : Optional.empty();
    }

    static String src(UUID photoId) {
        return "/media/" + photoId + "/large";
    }

    /** Sin lo que acompaña a la dirección al servirla (el permiso de un enlace), que nunca se guarda. */
    static String stored(String src) {
        Matcher matcher = SRC_WITH_QUERY.matcher(src);
        return matcher.matches() ? matcher.group(1) : src;
    }

    /** Los viajes que contienen cada foto, por el índice de {@code stop.photos}. Las que no están en ninguno, faltan. */
    Map<UUID, Set<UUID>> tripsWith(Collection<UUID> photoIds) {
        Map<UUID, Set<UUID>> trips = new HashMap<>();
        if (!photoIds.isEmpty()) {
            jdbc.query("""
                    SELECT DISTINCT p.id, s.trip_id FROM unnest(?::uuid[]) AS p(id)
                    JOIN stop s ON s.photos @> jsonb_build_array(
                        jsonb_build_object('src', '/media/' || p.id::text || '/large'))""",
                    row -> {
                        trips.computeIfAbsent(row.getObject(1, UUID.class), id -> new HashSet<>())
                                .add(row.getObject(2, UUID.class));
                    }, (Object) array(photoIds));
        }
        return trips;
    }

    static String[] array(Collection<UUID> ids) {
        return ids.stream().map(UUID::toString).toArray(String[]::new);
    }

    /** Los ids de {@code photoIds} cuyo {@code src} (/media/{id}/...) está en alguna parada. */
    public Set<UUID> referencedAmong(Collection<UUID> photoIds) {
        if (photoIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList("""
                SELECT p.id FROM unnest(?::uuid[]) AS p(id)
                WHERE EXISTS (SELECT 1 FROM stop s WHERE position('/media/' || p.id::text || '/' IN s.photos::text) > 0)""",
                UUID.class, (Object) array(photoIds)));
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
