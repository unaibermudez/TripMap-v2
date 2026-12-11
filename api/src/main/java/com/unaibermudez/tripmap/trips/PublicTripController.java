package com.unaibermudez.tripmap.trips;

import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/public/trips")
class PublicTripController {

    private static final MediaType GEO_JSON = MediaType.parseMediaType("application/geo+json");

    private final PublicTripService service;

    PublicTripController(PublicTripService service) {
        this.service = service;
    }

    @GetMapping("/{slug}")
    PublicTripService.TripView trip(@PathVariable String slug) {
        return service.findTrip(slug).orElseThrow(PublicTripController::notFound);
    }

    @GetMapping("/{slug}/geometry")
    ResponseEntity<?> geometry(@PathVariable String slug, WebRequest request) {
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
