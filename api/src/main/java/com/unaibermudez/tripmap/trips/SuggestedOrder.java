package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.util.List;
import java.util.UUID;

/** El orden de paradas sugerido para un viaje y lo que se ahorra, sin aplicarlo. */
@Schema(name = "SuggestedOrder", description = "Orden sugerido de las paradas por capítulo; no modifica el viaje.")
public record SuggestedOrder(
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Los capítulos, en su orden.")
        List<ChapterOrder> chapters,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Metros en línea recta del orden actual.")
        long currentDistanceM,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Metros en línea recta del orden sugerido.")
        long suggestedDistanceM) {

    @Schema(name = "SuggestedChapterOrder", description = "Las paradas de un capítulo en el orden sugerido.")
    public record ChapterOrder(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID chapterId,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Ids de parada del capítulo; la primera no se mueve. Si el actual ya es el mejor, el actual.")
            List<UUID> stopIds) {
    }
}
