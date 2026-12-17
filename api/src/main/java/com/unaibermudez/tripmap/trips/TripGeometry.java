package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.util.List;
import java.util.UUID;

/** La geometría de un viaje como GeoJSON: un LineString por tramo de llegada. */
@Schema(name = "TripGeometry", description = "GeoJSON FeatureCollection con un LineString por tramo.")
public record TripGeometry(
        @Schema(requiredMode = RequiredMode.REQUIRED, allowableValues = "FeatureCollection") String type,
        @Schema(requiredMode = RequiredMode.REQUIRED) List<SegmentFeature> features) {

    @Schema(description = "El tramo de llegada a una parada.")
    public record SegmentFeature(
            @Schema(requiredMode = RequiredMode.REQUIRED, allowableValues = "Feature") String type,
            @Schema(requiredMode = RequiredMode.REQUIRED) SegmentProperties properties,
            @Schema(requiredMode = RequiredMode.REQUIRED) LineStringGeometry geometry) {
    }

    public record SegmentProperties(
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Parada a la que llega el tramo.")
            UUID stopId,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Cómo se calculó la geometría.")
            RouteSegment.Source source,
            @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                    description = "Metros por carretera; solo cuando el tramo sale de OSRM.")
            Double distanceM,
            @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                    description = "Segundos por carretera; solo cuando el tramo sale de OSRM.")
            Integer durationS) {
    }

    public record LineStringGeometry(
            @Schema(requiredMode = RequiredMode.REQUIRED, allowableValues = "LineString") String type,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Posiciones [lng, lat].")
            List<List<Double>> coordinates) {
    }
}
