package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.util.List;
import java.util.UUID;

/** El orden de paradas sugerido para un viaje y lo que se ahorra, sin aplicarlo. */
@Schema(name = "SuggestedOrder", description = "Orden sugerido de las paradas; no modifica el viaje.")
public record SuggestedOrder(
        @Schema(requiredMode = RequiredMode.REQUIRED,
                description = "Ids de parada en el orden sugerido; la primera no se mueve. Si el actual ya es el mejor, el actual.")
        List<UUID> stopIds,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Metros en línea recta del orden actual.")
        long currentDistanceM,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Metros en línea recta del orden sugerido.")
        long suggestedDistanceM) {
}
