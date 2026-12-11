package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Tag(name = "public", description = "Lectura de viajes públicos, sin sesión")
@RequestMapping("/api/v1/public/trips")
class PublicTripController {

    private static final MediaType GEO_JSON = MediaType.parseMediaType("application/geo+json");

    private final PublicTripService service;

    PublicTripController(PublicTripService service) {
        this.service = service;
    }

    @GetMapping("/{slug}")
    @Operation(operationId = "getPublicTrip", summary = "Un viaje público con su itinerario")
    @ApiResponse(responseCode = "200", description = "El viaje",
            content = @Content(mediaType = "application/json",
                    schema = @Schema(implementation = PublicTripService.TripView.class)))
    @ApiResponse(responseCode = "404", description = "El viaje no existe o no es público",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    PublicTripService.TripView trip(@PathVariable String slug) {
        return service.findTrip(slug).orElseThrow(PublicTripController::notFound);
    }

    @GetMapping(value = "/{slug}/geometry", produces = "application/geo+json")
    @Operation(operationId = "getPublicTripGeometry", summary = "Los tramos del viaje como GeoJSON",
            description = "Lleva ETag débil: con `If-None-Match` coincidente responde 304.")
    @ApiResponse(responseCode = "200", description = "FeatureCollection de LineString",
            content = @Content(mediaType = "application/geo+json", schema = @Schema(implementation = TripGeometry.class)))
    @ApiResponse(responseCode = "304", description = "Sin cambios", content = @Content)
    @ApiResponse(responseCode = "404", description = "El viaje no existe o no es público",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripGeometry> geometry(@PathVariable String slug, WebRequest request) {
        PublicTripService.Geometry geometry = service.findGeometry(slug).orElseThrow(PublicTripController::notFound);
        if (request.checkNotModified(geometry.etag())) {
            return null;
        }
        return ResponseEntity.ok()
                .eTag(geometry.etag())
                .cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePublic().mustRevalidate())
                .contentType(GEO_JSON)
                .body(geometry.featureCollection());
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Viaje no encontrado");
    }
}
