package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/** Un viaje en la lista de «Mis viajes». Lo construye la consulta de {@link TripRepository}. */
@Schema(name = "TripSummary")
record TripSummary(
        @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
        @Schema(requiredMode = RequiredMode.REQUIRED) String slug,
        @Schema(requiredMode = RequiredMode.REQUIRED) String title,
        @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Kind kind,
        @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Visibility visibility,
        @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) LocalDate startDate,
        @Schema(requiredMode = RequiredMode.REQUIRED) long stopCount,
        @Schema(requiredMode = RequiredMode.REQUIRED) Instant updatedAt,
        @Schema(requiredMode = RequiredMode.REQUIRED) long version) {
}
