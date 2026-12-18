package com.unaibermudez.tripmap.ingest;

import com.unaibermudez.tripmap.trips.ItineraryDocument;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.util.UUID;

/** Lo que entra y sale al aceptar una propuesta. */
final class StopProposalDecision {

    private StopProposalDecision() {
    }

    @Schema(name = "StopProposalCorrection", description = "Lo que se corrige de la propuesta al aceptarla. Todo es "
            + "opcional: lo que falta sale de la propuesta o del itinerario.")
    record Correction(
            @Schema(nullable = true, description = "Nombre y título de la parada.") String name,
            @Schema(nullable = true, description = "País ISO 3166-1 alfa-2 en mayúsculas; obligatorio si la "
                    + "propuesta no lo trae y no hay parada anterior de la que heredarlo.") String country,
            @Schema(nullable = true, description = "Con `lng`: los dos o ninguno.") Double lat,
            @Schema(nullable = true, description = "Con `lat`: los dos o ninguno.") Double lng,
            @Schema(nullable = true, description = "Capítulo del viaje; por defecto, el último.") UUID chapterId,
            @Schema(nullable = true, minimum = "1") Integer dayStart,
            @Schema(nullable = true, minimum = "1") Integer dayEnd) {
    }

    @Schema(name = "AcceptedStopProposal", description = "La parada creada y el itinerario guardado, con su nueva "
            + "versión en el ETag.")
    record Accepted(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID stopId,
            @Schema(requiredMode = RequiredMode.REQUIRED) ItineraryDocument itinerary) {
    }
}
