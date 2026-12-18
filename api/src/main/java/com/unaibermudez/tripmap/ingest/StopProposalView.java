package com.unaibermudez.tripmap.ingest;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

/**
 * El lote de propuestas de un viaje. Todo es privado de quien edita: lleva la posición y la hora de las fotos.
 */
@Schema(name = "StopProposalBatch", description = "El lote vivo de propuestas de parada de un viaje, a partir de "
        + "sus fotos. Solo lo ve quien puede editar el viaje.")
public record StopProposalView(
        @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "PENDING mientras se genera (las propuestas "
                + "son las del lote anterior, si las hay); READY cuando están; FAILED si el último intento "
                + "falló (la cola lo reintenta; se puede volver a pedir).") Status status,
        @Schema(requiredMode = RequiredMode.REQUIRED) Instant createdAt,
        @Schema(nullable = true) Instant finishedAt,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Fotos sin GPS, que no se pueden situar.")
        int photosWithoutGps,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Fotos con GPS que no entraron en ningún "
                + "grupo.") int photosNoise,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "En orden cronológico.")
        List<Proposal> proposals) {

    public enum Status { PENDING, READY, FAILED }

    public enum ProposalStatus { PENDING, ACCEPTED, DISCARDED }

    @Schema(name = "StopProposal")
    public record Proposal(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) int position,
            @Schema(requiredMode = RequiredMode.REQUIRED) double lat,
            @Schema(requiredMode = RequiredMode.REQUIRED) double lng,
            @Schema(nullable = true, description = "Nombre del lugar; nulo si no se encontró.") String name,
            @Schema(nullable = true, description = "País ISO 3166-1 alfa-2 en mayúsculas.") String country,
            @Schema(nullable = true, description = "Hora de cámara de la primera foto, sin zona.")
            LocalDateTime firstTakenAt,
            @Schema(nullable = true, description = "Hora de cámara de la última foto, sin zona.")
            LocalDateTime lastTakenAt,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Las fotos del grupo, por hora.")
            List<UUID> photoIds,
            @Schema(requiredMode = RequiredMode.REQUIRED) ProposalStatus status) {
    }
}
