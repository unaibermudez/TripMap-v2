package com.unaibermudez.tripmap.ingest;

import com.unaibermudez.tripmap.geocoding.ReversePlace;
import com.unaibermudez.tripmap.jobs.JobHandler;
import com.unaibermudez.tripmap.jobs.JobQueue;
import com.unaibermudez.tripmap.trips.SharedTrips;
import java.sql.Array;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Propuestas de parada a partir de las fotos de un viaje. Pedirlas ({@link #request}) solo reserva el lote y
 * encola un trabajo; el trabajo agrupa, pone nombre (lento: 1 petición por segundo) y guarda.
 *
 * <p>Un viaje tiene un solo lote, que se reutiliza al volver a pedirlas. Al terminar el trabajo se borran las
 * propuestas PENDING del lote y se guardan las nuevas, salvo los grupos cuyas fotos ya están en una propuesta
 * aceptada o descartada: lo que el usuario ya decidió no vuelve a salir.
 *
 * <p>No se loguea nada de las fotos: posición y hora son privadas.
 */
@Component
class StopProposals implements JobHandler {

    static final String JOB_TYPE = "ingest.proposals";
    private static final Logger log = LoggerFactory.getLogger(StopProposals.class);

    record ProposalJob(UUID tripId) {
    }

    private final JdbcTemplate jdbc;
    private final JobQueue queue;
    private final SharedTrips trips;
    private final PhotoClusterer clusterer;
    private final PhotoGroupNamer namer;
    private final JsonMapper json;
    private final TransactionTemplate tx;

    StopProposals(JdbcTemplate jdbc, JobQueue queue, SharedTrips trips, PhotoClusterer clusterer,
            PhotoGroupNamer namer, JsonMapper json, PlatformTransactionManager transactionManager) {
        this.jdbc = jdbc;
        this.queue = queue;
        this.trips = trips;
        this.clusterer = clusterer;
        this.namer = namer;
        this.json = json;
        this.tx = new TransactionTemplate(transactionManager);
    }

    /** Autoriza (404/403) antes de tocar nada, deja el lote en PENDING y encola el trabajo. */
    StopProposalView request(UUID tripId) {
        trips.requireEditable(tripId);
        return tx.execute(status -> {
            UUID batchId = jdbc.queryForObject("""
                    INSERT INTO stop_proposal_batch (id, trip_id, status) VALUES (?, ?, 'PENDING')
                    ON CONFLICT (trip_id) DO UPDATE
                        SET status = 'PENDING', created_at = now(), finished_at = NULL
                    RETURNING id""", UUID.class, UUID.randomUUID(), tripId);
            queue.enqueueIfAbsent(JOB_TYPE, new ProposalJob(tripId));
            return find(batchId).orElseThrow();
        });
    }

    void requireEditable(UUID tripId) {
        trips.requireEditable(tripId);
    }

    Optional<StopProposalView> findByTrip(UUID tripId) {
        return jdbc.queryForList("SELECT id FROM stop_proposal_batch WHERE trip_id = ?", UUID.class, tripId)
                .stream().findFirst().flatMap(this::find);
    }

    @Override
    public String type() {
        return JOB_TYPE;
    }

    @Override
    public void handle(String payload) {
        UUID tripId = json.readValue(payload, ProposalJob.class).tripId();
        try {
            // Fuera de la transacción: poner nombre tarda un segundo por grupo.
            PhotoClusters clusters = clusterer.cluster(tripId);
            List<Optional<ReversePlace>> places = namer.name(clusters.groups());
            tx.executeWithoutResult(status -> store(tripId, clusters, places));
        } catch (RuntimeException e) {
            // La cola reintenta; mientras, el lote dice que el último intento falló.
            jdbc.update("UPDATE stop_proposal_batch SET status = 'FAILED', finished_at = now() WHERE trip_id = ?",
                    tripId);
            throw e;
        }
    }

    private void store(UUID tripId, PhotoClusters clusters, List<Optional<ReversePlace>> places) {
        List<UUID> batch = jdbc.queryForList(
                "SELECT id FROM stop_proposal_batch WHERE trip_id = ? FOR UPDATE", UUID.class, tripId);
        if (batch.isEmpty()) {
            return; // el viaje se borró mientras tanto
        }
        UUID batchId = batch.getFirst();
        jdbc.update("DELETE FROM stop_proposal WHERE batch_id = ? AND status = 'PENDING'", batchId);
        Set<UUID> decided = new HashSet<>();
        jdbc.query("SELECT photo_ids FROM stop_proposal WHERE batch_id = ?",
                rs -> {
                    decided.addAll(uuids(rs.getArray("photo_ids")));
                }, batchId);
        int kept = 0;
        for (int i = 0; i < clusters.groups().size(); i++) {
            PhotoGroup group = clusters.groups().get(i);
            if (decided.containsAll(group.photoIds())) {
                continue;
            }
            ReversePlace place = places.get(i).orElse(null);
            jdbc.update(con -> {
                var ps = con.prepareStatement("""
                        INSERT INTO stop_proposal (id, batch_id, position, lat, lng, name, country,
                                                   first_taken_at, last_taken_at, photo_ids)
                        VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)""");
                ps.setObject(1, UUID.randomUUID());
                ps.setObject(2, batchId);
                ps.setDouble(3, group.lat());
                ps.setDouble(4, group.lng());
                ps.setString(5, place == null ? null : place.name());
                ps.setString(6, place == null ? null : place.country());
                ps.setTimestamp(7, group.firstAt() == null ? null : Timestamp.valueOf(group.firstAt()));
                ps.setTimestamp(8, group.lastAt() == null ? null : Timestamp.valueOf(group.lastAt()));
                ps.setArray(9, con.createArrayOf("uuid", group.photoIds().toArray()));
                return ps;
            });
            kept++;
        }
        // Posiciones 0..n-1 en orden de hora (las sin hora, al final), también para las ya decididas.
        jdbc.update("""
                UPDATE stop_proposal p SET position = r.pos
                FROM (SELECT id, row_number() OVER (ORDER BY first_taken_at NULLS LAST, lat, lng) - 1 AS pos
                      FROM stop_proposal WHERE batch_id = ?) r
                WHERE p.id = r.id""", batchId);
        jdbc.update("""
                UPDATE stop_proposal_batch SET status = 'READY', finished_at = now(), without_gps = ?, noise = ?
                WHERE id = ?""", clusters.withoutGps().size(), clusters.noise().size(), batchId);
        log.info("Propuestas del viaje {} generadas: {}", tripId, kept);
    }

    private Optional<StopProposalView> find(UUID batchId) {
        List<StopProposalView.Proposal> proposals = jdbc.query("""
                SELECT id, position, lat, lng, name, country, first_taken_at, last_taken_at, photo_ids, status
                FROM stop_proposal WHERE batch_id = ? ORDER BY position""", (rs, i) -> {
            Timestamp first = rs.getTimestamp("first_taken_at");
            Timestamp last = rs.getTimestamp("last_taken_at");
            return new StopProposalView.Proposal(rs.getObject("id", UUID.class), rs.getInt("position"),
                    rs.getDouble("lat"), rs.getDouble("lng"), rs.getString("name"), rs.getString("country"),
                    first == null ? null : first.toLocalDateTime(), last == null ? null : last.toLocalDateTime(),
                    uuids(rs.getArray("photo_ids")), StopProposalView.ProposalStatus.valueOf(rs.getString("status")));
        }, batchId);
        return jdbc.query("""
                SELECT id, status, created_at, finished_at, without_gps, noise
                FROM stop_proposal_batch WHERE id = ?""", (rs, i) -> {
            Timestamp finished = rs.getTimestamp("finished_at");
            return new StopProposalView(rs.getObject("id", UUID.class),
                    StopProposalView.Status.valueOf(rs.getString("status")),
                    rs.getTimestamp("created_at").toInstant(), finished == null ? null : finished.toInstant(),
                    rs.getInt("without_gps"), rs.getInt("noise"), proposals);
        }, batchId).stream().findFirst();
    }

    private static List<UUID> uuids(Array array) throws SQLException {
        List<UUID> ids = new ArrayList<>();
        for (Object o : (Object[]) array.getArray()) {
            ids.add((UUID) o);
        }
        return ids;
    }
}
