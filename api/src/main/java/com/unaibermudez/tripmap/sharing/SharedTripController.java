package com.unaibermudez.tripmap.sharing;

import com.unaibermudez.tripmap.trips.GeometryView;
import com.unaibermudez.tripmap.trips.SharedTrips;
import com.unaibermudez.tripmap.trips.TripGeometry;
import com.unaibermudez.tripmap.trips.TripView;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.server.ResponseStatusException;

/**
 * Lectura de un viaje con un enlace compartido, sin sesión. El enlace se
 * comprueba en cada petición y las respuestas no se guardan en cachés
 * compartidas, para que revocarlo corte el acceso en la siguiente petición.
 * Un enlace que no existe, está revocado o caducado, o cuyo viaje es privado,
 * da el mismo 404.
 */
@RestController
@Tag(name = "public", description = "Lectura de viajes públicos, sin sesión")
@RequestMapping("/api/v1/public/shared/{token}")
class SharedTripController {

    private static final MediaType GEO_JSON = MediaType.parseMediaType("application/geo+json");
    private static final String NO_REFERRER = "no-referrer";

    private final ShareLinkService links;
    private final SharedTrips trips;
    private final PhotoLinks photos;

    SharedTripController(ShareLinkService links, SharedTrips trips, PhotoLinks photos) {
        this.links = links;
        this.trips = trips;
        this.photos = photos;
    }

    @GetMapping
    @Operation(operationId = "getSharedTrip", summary = "Un viaje con su ruta, por enlace compartido")
    @ApiResponse(responseCode = "200", description = "El viaje", content = @Content(mediaType = "application/json",
            schema = @Schema(implementation = TripView.class)))
    @ApiResponse(responseCode = "404", description = "El enlace no vale o el viaje es privado", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripView> trip(@PathVariable String token) {
        TripView view = links.resolve(token)
                .flatMap(link -> trips.findView(link.getTripId()).map(trip -> photos.withPermits(trip, link.getId())))
                .orElseThrow(SharedTripController::notFound);
        return ResponseEntity.ok().cacheControl(CacheControl.noCache().cachePrivate())
                .header("Referrer-Policy", NO_REFERRER).body(view);
    }

    @GetMapping(value = "/geometry", produces = "application/geo+json")
    @Operation(operationId = "getSharedTripGeometry", summary = "Los tramos del viaje como GeoJSON, por enlace",
            description = "Lleva ETag débil: con `If-None-Match` coincidente responde 304, tras comprobar el enlace.")
    @ApiResponse(responseCode = "200", description = "FeatureCollection de LineString",
            content = @Content(mediaType = "application/geo+json", schema = @Schema(implementation = TripGeometry.class)))
    @ApiResponse(responseCode = "304", description = "Sin cambios", content = @Content)
    @ApiResponse(responseCode = "404", description = "El enlace no vale o el viaje es privado", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripGeometry> geometry(@PathVariable String token, WebRequest request) {
        GeometryView geometry = links.resolve(token).map(ShareLink::getTripId).flatMap(trips::findGeometry)
                .orElseThrow(SharedTripController::notFound);
        if (request.checkNotModified(geometry.etag())) {
            return null;
        }
        return ResponseEntity.ok().eTag(geometry.etag()).cacheControl(CacheControl.noCache().cachePrivate())
                .header("Referrer-Policy", NO_REFERRER).contentType(GEO_JSON).body(geometry.featureCollection());
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Enlace no válido");
    }
}
