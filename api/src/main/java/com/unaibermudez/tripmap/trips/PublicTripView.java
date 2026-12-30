package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.PublicAuthors.PublicAuthor;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.LocalDate;
import java.util.UUID;

/**
 * {@link TripView} más su autor. Es un tipo aparte para que el enlace compartido, que sirve
 * {@code TripView}, no pueda llevarlo.
 */
@Schema(name = "PublicTripView", description = "Un viaje público con su ruta y su autor.")
record PublicTripView(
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
        @Schema(requiredMode = RequiredMode.REQUIRED) ItineraryDocument itinerary,
        @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                description = "Nulo si el autor aún no ha elegido usuario (o no se puede enseñar).")
        String authorUsername,
        @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                description = "Nulo a la vez que `authorUsername`.")
        String authorDisplayName) {

    static PublicTripView of(TripView trip, PublicAuthor author) {
        return new PublicTripView(trip.id(), trip.slug(), trip.title(), trip.description(), trip.idea(),
                trip.startDate(), trip.visibility(), trip.featured(), trip.version(), trip.itinerary(),
                author == null ? null : author.username(), author == null ? null : author.displayName());
    }
}
