package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Un viaje en la lista de «Mis viajes». Los campos de {@link TripRepository.TripRow} salen de la consulta; la
 * portada y el trazo los añade {@link TripService#listMine} con una sola consulta más para toda la página.
 * Los campos nuevos (días, capítulos, portada y trazo) no son obligatorios: un cliente que no los conozca no se rompe.
 */
@Schema(name = "TripSummary")
record TripSummary(
        @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
        @Schema(requiredMode = RequiredMode.REQUIRED) String slug,
        @Schema(requiredMode = RequiredMode.REQUIRED) String title,
        @Schema(requiredMode = RequiredMode.REQUIRED,
                description = "Si es una idea de viaje generada por TripMap.") boolean idea,
        @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Visibility visibility,
        @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) LocalDate startDate,
        @Schema(requiredMode = RequiredMode.REQUIRED) long stopCount,
        @Schema(requiredMode = RequiredMode.REQUIRED) Instant updatedAt,
        @Schema(requiredMode = RequiredMode.REQUIRED) long version,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED, description = "El último día del viaje; 0 sin paradas.")
        int days,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED) int chapters,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                description = "Foto de portada, con el criterio del catálogo; nulo si el viaje no tiene fotos.")
        String coverSrc,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true) Integer coverWidth,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true) Integer coverHeight,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                description = "Punto de interés de la foto, `x% y%`.") String coverFocus,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED,
                description = "Posiciones [lng, lat] de las paradas en orden, como mucho "
                        + TripService.MAX_TRACE_POINTS + ", para el minimapa.") List<List<Double>> trace) {
}
