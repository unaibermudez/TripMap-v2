package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.platform.QuotaService;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import jakarta.persistence.EntityManager;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * La papelera: un viaje borrado se guarda {@code tripmap.trash.retention} y después se purga. Mientras está en
 * ella sigue contando en la cuota y conserva su slug, su ruta y sus fotos, pero para todo lo demás no existe
 * (ver {@code @SQLRestriction} en {@link Trip} y {@link TripAccessPolicy}).
 *
 * <p>Todo lo que cambia algo bloquea antes la cuenta del dueño y después el viaje, el orden en que se borra una
 * cuenta (la cuenta y lo que cuelga de ella). Al revés, borrar un viaje y su cuenta a la vez se interbloquea.
 */
@Service
class TripTrash {

    private static final int BATCH = 100;
    private static final Logger log = LoggerFactory.getLogger(TripTrash.class);

    @Schema(name = "TrashedTrip", description = "Un viaje de la papelera, con lo justo para pintar su tarjeta.")
    record TrashedTrip(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) LocalDate startDate,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant deletedAt,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Desde cuándo se puede borrar del todo solo.") Instant purgeAt,
            @Schema(requiredMode = RequiredMode.REQUIRED) long stopCount,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "El último día del viaje; 0 sin paradas.") int days,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "La foto de portada; nula si no tiene fotos.") String coverSrc,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) Integer coverWidth,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) Integer coverHeight,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String coverFocus,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Puntos [lng, lat] de la ruta, simplificada.") List<List<Double>> trace) {
    }

    @Schema(name = "Trash")
    record Trash(
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Días que se guarda un viaje borrado.") long retentionDays,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Del último borrado al primero.") List<TrashedTrip> items) {
    }

    private record Row(UUID id, String title, LocalDate startDate, Instant deletedAt, long stops, int days) {
    }

    private final TripRepository trips;
    private final TripAccessPolicy policy;
    private final QuotaService quota;
    private final RoadRoutes roads;
    private final JdbcTemplate jdbc;
    private final EntityManager entityManager;
    private final ApplicationEventPublisher events;
    private final TransactionTemplate tx;
    private final Duration retention;

    TripTrash(TripRepository trips, TripAccessPolicy policy, QuotaService quota, RoadRoutes roads, JdbcTemplate jdbc,
            EntityManager entityManager, ApplicationEventPublisher events,
            PlatformTransactionManager transactionManager, @Value("${tripmap.trash.retention}") Duration retention) {
        this.trips = trips;
        this.policy = policy;
        this.quota = quota;
        this.roads = roads;
        this.jdbc = jdbc;
        this.entityManager = entityManager;
        this.events = events;
        this.tx = new TransactionTemplate(transactionManager);
        this.retention = retention;
    }

    @Transactional(readOnly = true)
    public Trash list() {
        List<Row> rows = jdbc.query("""
                SELECT t.id, t.title, t.start_date, t.deleted_at, count(s.id) AS stops,
                       coalesce(max(coalesce(s.day_end, s.day_start)), 0) AS days
                FROM trip t LEFT JOIN stop s ON s.trip_id = t.id
                WHERE t.owner_id = ? AND t.deleted_at IS NOT NULL
                GROUP BY t.id ORDER BY t.deleted_at DESC, t.id""",
                (rs, n) -> new Row(rs.getObject("id", UUID.class), rs.getString("title"),
                        rs.getObject("start_date", LocalDate.class), rs.getTimestamp("deleted_at").toInstant(),
                        rs.getLong("stops"), rs.getInt("days")), CurrentUser.id());
        Map<UUID, List<TripRepository.StopPhotos>> stops = trips.findStopPhotosByTripIds(
                rows.stream().map(Row::id).toList()).stream()
                .collect(Collectors.groupingBy(TripRepository.StopPhotos::tripId));
        return new Trash(retention.toDays(), rows.stream().map(row -> {
            List<TripRepository.StopPhotos> own = stops.getOrDefault(row.id(), List.of());
            CatalogService.Cover cover = CatalogService.coverOf(own);
            return new TrashedTrip(row.id(), row.title(), row.startDate(), row.deletedAt(),
                    row.deletedAt().plus(retention), row.stops(), row.days(), cover == null ? null : cover.src(),
                    cover == null ? null : cover.width(), cover == null ? null : cover.height(),
                    cover == null ? null : cover.focus(),
                    CatalogService.trace(own.stream().map(TripRepository.StopPhotos::point).toList(),
                            TripService.MAX_TRACE_POINTS));
        }).toList());
    }

    /** Lo retira de todas partes: vuelve a privado, sale de los destacados y pierde sus enlaces. */
    @Transactional
    public void trash(UUID id) {
        lockOwner(policy.requireEditable(id).getOwnerId());
        moveToTrash(id);
    }

    /**
     * Lo mismo con un viaje propio y solo si sigue en {@code version}, que se mira con el viaje ya bloqueado.
     * Devuelve hasta cuándo se puede recuperar.
     */
    @Transactional
    public Instant trashOwned(UUID id, long version) {
        UUID owner = CurrentUser.id();
        lockOwner(owner);
        jdbc.queryForList("SELECT id FROM trip WHERE id = ? AND owner_id = ? FOR UPDATE", id, owner);
        OwnedTrips.requireVersion(policy.requireOwned(id), version);
        moveToTrash(id);
        return jdbc.queryForObject("SELECT deleted_at FROM trip WHERE id = ?", Timestamp.class, id).toInstant()
                .plus(retention);
    }

    /** Con la cuenta ya bloqueada. */
    private void moveToTrash(UUID id) {
        requireOne(jdbc.update("""
                UPDATE trip SET deleted_at = now(), visibility = 'PRIVATE', featured = false, version = version + 1,
                    updated_at = now()
                WHERE id = ? AND deleted_at IS NULL""", id));
        jdbc.update("DELETE FROM profile_highlight WHERE trip_id = ?", id);
        events.publishEvent(new TripAccessRevoked(id));
    }

    /** Vuelve privado. La versión sube, así que un ETag de antes de borrarlo ya no sirve para guardar. */
    @Transactional
    public TripService.TripDetails restore(UUID id) {
        lockOwner(policy.requireInTrash(id).getOwnerId());
        requireOne(jdbc.update("""
                UPDATE trip SET deleted_at = NULL, visibility = 'PRIVATE', featured = false, version = version + 1,
                    updated_at = now()
                WHERE id = ? AND deleted_at IS NOT NULL""", id));
        // Otra vez: un enlace que se estaba creando mientras se borraba el viaje pudo entrar después.
        events.publishEvent(new TripAccessRevoked(id));
        entityManager.clear();
        Trip trip = trips.findById(id).orElseThrow();
        // Los trabajos de sus tramos que tocaron estando en la papelera acabaron sin hacer nada.
        roads.enqueueMissing(trip);
        return TripService.TripDetails.of(trip, true);
    }

    @Transactional
    public void deleteForever(UUID id) {
        Trip trip = policy.requireInTrash(id);
        // Con su fecha y no con la hora de aquí, que puede ir por detrás de la de la base.
        requireOne(delete(id, trip.getOwnerId(), trip.getDeletedAt()));
    }

    /** Borra del todo los viajes que cumplen el plazo en {@code now}, cada uno en su transacción. */
    int purge(Instant now) {
        Instant limit = now.minus(retention);
        int purged = 0;
        UUID after = new UUID(0, 0);
        List<Map.Entry<UUID, UUID>> batch;
        do {
            batch = jdbc.query("""
                    SELECT id, owner_id FROM trip WHERE deleted_at <= ? AND id > ? ORDER BY id LIMIT ?""",
                    (rs, n) -> Map.entry(rs.getObject("id", UUID.class), rs.getObject("owner_id", UUID.class)),
                    Timestamp.from(limit), after, BATCH);
            for (Map.Entry<UUID, UUID> trip : batch) {
                try {
                    purged += tx.execute(status -> delete(trip.getKey(), trip.getValue(), limit));
                } catch (RuntimeException e) {
                    log.warn("No se ha podido purgar el viaje {}; se reintenta en la siguiente pasada",
                            trip.getKey(), e);
                }
                after = trip.getKey();
            }
        } while (batch.size() == BATCH);
        if (purged > 0) {
            log.info("Papelera: {} viajes borrados del todo", purged);
        }
        return purged;
    }

    /**
     * Borra la fila si sigue en la papelera desde {@code limit} o antes; lo demás cae por las FK y las fotos las
     * recoge {@code PhotoSweeper}. Solo quien borra la fila libera la cuota. Devuelve cuántas borró.
     */
    private int delete(UUID id, UUID ownerId, Instant limit) {
        lockOwner(ownerId);
        int deleted = jdbc.update("DELETE FROM trip WHERE id = ? AND deleted_at <= ?", id, Timestamp.from(limit));
        quota.release(ownerId, QuotaService.Resource.TRIPS, deleted);
        return deleted;
    }

    /** FOR UPDATE: es lo que choca con el FOR KEY SHARE de {@link QuotaService#reserve} y de los destacados. */
    private void lockOwner(UUID ownerId) {
        jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", ownerId);
    }

    /** Entre la autorización y el bloqueo, otra petición pudo mover el viaje: para esta, ya no está. */
    private static void requireOne(int rows) {
        if (rows == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, TripAccessPolicy.NOT_FOUND);
        }
    }
}
