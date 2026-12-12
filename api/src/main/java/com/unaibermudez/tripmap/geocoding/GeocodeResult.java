package com.unaibermudez.tripmap.geocoding;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.util.List;

/** Un lugar encontrado, ya mapeado desde Nominatim. */
@Schema(description = "Un lugar encontrado por la geocodificación.")
public record GeocodeResult(
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Nombre corto del lugar.",
                example = "Reikiavik") String name,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Nombre completo, con la jerarquía de regiones.",
                example = "Reikiavik, Capital Region, Islandia") String displayName,
        @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                description = "Código ISO 3166-1 alfa-2 en mayúsculas, el mismo formato que `country` de una "
                        + "parada; nulo si Nominatim no lo da.", example = "IS") String country,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "[lng, lat], como GeoJSON y como `coords` de "
                + "una parada: se puede copiar tal cual.", minLength = 2, maxLength = 2,
                example = "[-21.94, 64.14]") List<Double> coords) {
}
