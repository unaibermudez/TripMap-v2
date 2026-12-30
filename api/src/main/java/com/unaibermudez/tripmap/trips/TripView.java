package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.LocalDate;
import java.util.UUID;

/** Metadatos del viaje y su itinerario. Es público porque lo sirven también los enlaces compartidos. */
@Schema(name = "TripView", description = "Un viaje con sus metadatos y su ruta.")
public record TripView(
        @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Identificador de la URL pública.")
        String slug,
        @Schema(requiredMode = RequiredMode.REQUIRED) String title,
        @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String description,
        @Schema(requiredMode = RequiredMode.REQUIRED,
                description = "Si es una idea de viaje generada por TripMap.") boolean idea,
        @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                description = "Fecha del día 1; sin ella se muestra «Día N».")
        LocalDate startDate,
        @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Visibility visibility,
        @Schema(requiredMode = RequiredMode.REQUIRED) boolean featured,
        @Schema(requiredMode = RequiredMode.REQUIRED) long version,
        @Schema(requiredMode = RequiredMode.REQUIRED) ItineraryDocument itinerary) {
}
