package com.unaibermudez.tripmap.ingest;

import java.util.Collection;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Qué fotos retienen las propuestas de parada: las de una PENDING, que aún pueden acabar en una parada, y las de
 * una ACCEPTED, que pueden no haber cabido en ella (máximo 50 por parada). Las DISCARDED no retienen nada.
 */
@Service
public class ProposalPhotos {

    private final JdbcTemplate jdbc;

    ProposalPhotos(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Los ids de {@code photoIds} que están en alguna propuesta PENDING o ACCEPTED. */
    public Set<UUID> retainedAmong(Collection<UUID> photoIds) {
        if (photoIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList("""
                SELECT p.id FROM unnest(?::uuid[]) AS p(id)
                WHERE EXISTS (SELECT 1 FROM stop_proposal sp
                              WHERE sp.status IN ('PENDING', 'ACCEPTED') AND p.id = ANY (sp.photo_ids))""",
                UUID.class, (Object) photoIds.stream().map(UUID::toString).toArray(String[]::new)));
    }
}
