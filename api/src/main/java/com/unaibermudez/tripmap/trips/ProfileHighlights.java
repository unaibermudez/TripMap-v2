package com.unaibermudez.tripmap.trips;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Los destacados del perfil ({@code profile_highlight}). Los que dejan de ser públicos se quedan guardados
 * pero no se enseñan; los de un viaje borrado se quitan al ir a la
 * papelera ({@link TripTrash}).
 */
@Service
class ProfileHighlights {

    static final int MAX = 2;

    private final JdbcTemplate jdbc;

    ProfileHighlights(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Los que se enseñan: los que siguen siendo un viaje público de la persona. */
    @Transactional(readOnly = true)
    public List<UUID> visible(UUID userId) {
        return jdbc.queryForList("""
                SELECT h.trip_id FROM profile_highlight h
                JOIN trip t ON t.id = h.trip_id AND t.owner_id = h.user_id AND t.visibility = 'PUBLIC'
                    AND t.deleted_at IS NULL
                WHERE h.user_id = ? ORDER BY h.position""", UUID.class, userId);
    }

    /** Todos los guardados, para la exportación. */
    @Transactional(readOnly = true)
    public List<UUID> stored(UUID userId) {
        return jdbc.queryForList("SELECT trip_id FROM profile_highlight WHERE user_id = ? ORDER BY position",
                UUID.class, userId);
    }

    /** Sustituye los destacados. Un viaje ajeno, inexistente o no público da el mismo 400. */
    @Transactional
    public void replace(UUID userId, List<UUID> tripIds) {
        // Dos guardados a la vez de la misma persona van uno detrás de otro: borrar e insertar chocaría.
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", rs -> {
        }, "highlights:" + userId);
        // La cuenta antes que los viajes, como al borrarla (la cuenta y sus viajes en cascada): al revés, el
        // INSERT esperaría a la cuenta por la FK con los viajes ya bloqueados, y las dos se interbloquearían.
        jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR KEY SHARE", userId);
        check(userId, tripIds);
        jdbc.update("DELETE FROM profile_highlight WHERE user_id = ?", userId);
        for (int position = 0; position < tripIds.size(); position++) {
            jdbc.update("INSERT INTO profile_highlight (user_id, position, trip_id) VALUES (?, ?, ?)",
                    userId, position, tripIds.get(position));
        }
    }

    private void check(UUID userId, List<UUID> tripIds) {
        List<ItineraryViolation> errors = new ArrayList<>();
        for (int i = 0; i < tripIds.size(); i++) {
            UUID tripId = tripIds.get(i);
            String pointer = "/tripIds/" + i;
            if (tripIds.indexOf(tripId) != i) {
                errors.add(new ItineraryViolation(pointer, "duplicate", "Ese viaje está repetido."));
                // FOR SHARE: hasta guardar, nadie puede borrarlo ni cambiarle la visibilidad.
            } else if (jdbc.queryForList(
                    "SELECT id FROM trip WHERE id = ? AND owner_id = ? AND visibility = 'PUBLIC' "
                            + "AND deleted_at IS NULL FOR SHARE",
                    UUID.class, tripId, userId).isEmpty()) {
                errors.add(new ItineraryViolation(pointer, "not-eligible",
                        "Solo puedes destacar viajes tuyos que sean públicos."));
            }
        }
        if (!errors.isEmpty()) {
            throw TripService.invalid(errors);
        }
    }
}
