package com.unaibermudez.tripmap.trips;

import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * La copia previa: la última versión que escribió la persona antes de que la cambiara un asistente, una por viaje
 * (ADR 0011). También lleva la marca de quién escribió lo último, {@code trip.last_written_by_assistant}.
 */
@Component
class TripBackups {

    /** Lo que se guarda. {@code savedAt}, cuándo se hizo la copia. */
    record Backup(String title, String description, LocalDate startDate, ItineraryDocument itinerary,
            Instant savedAt) {
    }

    private static final String KEPT = "saved_at > now() - interval '30 days'";

    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    TripBackups(JdbcTemplate jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /** La que haya sin caducar, aunque todavía no se haya purgado. */
    Optional<Backup> find(UUID tripId) {
        return jdbc.query("""
                SELECT title, description, start_date, itinerary, saved_at FROM itinerary_backup
                WHERE trip_id = ? AND\s""" + KEPT,
                (rs, n) -> new Backup(rs.getString("title"), rs.getString("description"),
                        rs.getObject("start_date", LocalDate.class),
                        json.readValue(rs.getString("itinerary"), ItineraryDocument.class),
                        rs.getTimestamp("saved_at").toInstant()), tripId).stream().findFirst();
    }

    /**
     * Antes de que escriba el asistente, con el viaje ya bloqueado. Solo si lo último lo escribió la persona, y sin
     * sustituir una copia de hace menos de 7 días: si la persona retoca un viaje ya estropeado, la buena es la otra.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    void keepBeforeAssistant(Trip trip) {
        if (!trip.isLastWrittenByAssistant()) {
            save(trip, "now() + interval '7 days'",
                    "WHERE b.protected_until IS NULL OR b.protected_until <= now()");
        }
    }

    /** Al restaurar: la versión actual sustituye a la copia que se está usando, y queda sin proteger. */
    @Transactional(propagation = Propagation.MANDATORY)
    void swap(Trip trip) {
        save(trip, "NULL", "");
    }

    private void save(Trip trip, String protectedUntil, String onlyIf) {
        jdbc.update("""
                INSERT INTO itinerary_backup AS b (trip_id, title, description, start_date, itinerary, saved_at,
                    protected_until)
                VALUES (?, ?, ?, ?, ?::jsonb, now(), %s)
                ON CONFLICT (trip_id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description,
                    start_date = EXCLUDED.start_date, itinerary = EXCLUDED.itinerary, saved_at = EXCLUDED.saved_at,
                    protected_until = EXCLUDED.protected_until
                %s""".formatted(protectedUntil, onlyIf),
                new Object[] {trip.getId(), trip.getTitle(), trip.getDescription(), trip.getStartDate(),
                        json.writeValueAsString(ItineraryDocument.of(trip))},
                new int[] {Types.OTHER, Types.VARCHAR, Types.VARCHAR, Types.DATE, Types.VARCHAR});
    }

    /** En la transacción del guardado y después de él. No sube la versión. */
    @Transactional(propagation = Propagation.MANDATORY)
    void markWrittenBy(UUID tripId, boolean assistant) {
        jdbc.update("UPDATE trip SET last_written_by_assistant = ? WHERE id = ? AND last_written_by_assistant <> ?",
                assistant, tripId, assistant);
    }

    /** Las caducadas. Se salta las que alguien tiene bloqueadas para no interbloquearse con quien borra una cuenta. */
    @Transactional
    int purge() {
        return jdbc.update("DELETE FROM itinerary_backup WHERE trip_id IN (SELECT trip_id FROM itinerary_backup "
                + "WHERE NOT (" + KEPT + ") FOR UPDATE SKIP LOCKED)");
    }
}
