package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import jakarta.persistence.EntityManager;
import java.net.URI;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.ErrorResponseException;
import tools.jackson.databind.node.JsonNodeFactory;

/** Consultar y recuperar la copia previa de un viaje ({@link TripBackups}), también con MCP apagado. */
@Service
class TripRestore {

    static final URI BACKUP_NOT_FOUND = URI.create("urn:tripmap:problem:backup-not-found");

    @Schema(name = "TripBackup", description = "La versión del viaje anterior a lo que cambió un asistente.")
    record BackupInfo(
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Cuándo se guardó; nulo si no hay ninguna.") Instant savedAt) {
    }

    @Schema(name = "RestoredTripBackup")
    record Restored(
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "La misma que va en el ETag.") long version,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Fotos de la copia que ya no existen o no se pueden colocar, y se han omitido.")
            int omittedPhotos) {
    }

    private final TripAccessPolicy policy;
    private final TripBackups backups;
    private final TripService metadata;
    private final ItineraryService itinerary;
    private final JdbcTemplate jdbc;
    private final EntityManager entityManager;

    TripRestore(TripAccessPolicy policy, TripBackups backups, TripService metadata, ItineraryService itinerary,
            JdbcTemplate jdbc, EntityManager entityManager) {
        this.policy = policy;
        this.backups = backups;
        this.metadata = metadata;
        this.itinerary = itinerary;
        this.jdbc = jdbc;
        this.entityManager = entityManager;
    }

    @Transactional(readOnly = true)
    BackupInfo find(UUID tripId) {
        policy.requireEditable(tripId);
        return new BackupInfo(backups.find(tripId).map(TripBackups.Backup::savedAt).orElse(null));
    }

    /** Intercambia la versión actual y la copia, así que hacerlo otra vez lo deshace. */
    @Transactional
    Restored restore(UUID tripId, String ifMatch) {
        // Cuenta y viaje, el orden de todos; y se vuelve a leer, porque pudo cambiar mientras se esperaba.
        jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR KEY SHARE",
                policy.requireEditable(tripId).getOwnerId());
        jdbc.queryForList("SELECT id FROM trip WHERE id = ? FOR UPDATE", tripId);
        entityManager.clear();
        Trip trip = policy.requireEditable(tripId);
        TripService.requireVersion(ifMatch, trip.getVersion());
        TripBackups.Backup backup = backups.find(tripId).orElseThrow(TripRestore::notFound);

        backups.swap(trip);
        metadata.apply(tripId, ifMatch, JsonNodeFactory.instance.objectNode().put("title", backup.title())
                .put("description", backup.description())
                .put("startDate", backup.startDate() == null ? null : backup.startDate().toString()));
        ItineraryService.Restored restored = itinerary.restore(tripId, backup.itinerary());
        return new Restored(restored.version(), restored.omittedPhotos());
    }

    private static ErrorResponseException notFound() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND,
                "Este viaje no tiene una versión anterior que restaurar.");
        problem.setType(BACKUP_NOT_FOUND);
        problem.setTitle("Sin versión anterior");
        return new ErrorResponseException(HttpStatus.NOT_FOUND, problem, null);
    }
}
