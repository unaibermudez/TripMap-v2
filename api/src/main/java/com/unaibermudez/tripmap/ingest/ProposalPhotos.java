package com.unaibermudez.tripmap.ingest;

import java.util.Collection;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Qué fotos retienen las propuestas de parada: las de una PENDING, que aún pueden acabar en una parada, y las que
 * no cupieron en la parada de una ACCEPTED (máximo 50 por parada), mientras esa parada exista. Las que sí entraron
 * en la parada las retiene la parada (y si se quitan de ella, se barren). Las DISCARDED no retienen nada.
 */
@Service
public class ProposalPhotos {

    private final JdbcTemplate jdbc;

    ProposalPhotos(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Los ids de {@code photoIds} que retiene alguna propuesta. */
    public Set<UUID> retainedAmong(Collection<UUID> photoIds) {
        if (photoIds.isEmpty()) {
            return Set.of();
        }
        String[] ids = photoIds.stream().map(UUID::toString).toArray(String[]::new);
        Set<UUID> retained = new HashSet<>();
        // Primero las propuestas que tocan alguna de estas fotos (índices GIN); luego qué fotos son.
        jdbc.query("""
                SELECT unnest(photo_ids) FROM stop_proposal WHERE status = 'PENDING' AND photo_ids && ?::uuid[]
                UNION
                SELECT unnest(unplaced_photo_ids) FROM stop_proposal
                WHERE status = 'ACCEPTED' AND stop_id IS NOT NULL AND unplaced_photo_ids && ?::uuid[]""",
                rs -> {
                    retained.add(rs.getObject(1, UUID.class));
                }, ids, ids);
        retained.retainAll(new HashSet<>(photoIds));
        return retained;
    }
}
