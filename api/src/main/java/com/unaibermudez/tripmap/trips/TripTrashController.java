package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "trash", description = "La papelera: los viajes borrados que aún se pueden recuperar")
@RequestMapping("/api/v1/trips/trash")
class TripTrashController {

    private final TripTrash trash;

    TripTrashController(TripTrash trash) {
        this.trash = trash;
    }

    @GetMapping
    @Operation(operationId = "listTrash", summary = "Los viajes borrados del usuario, del último al primero")
    @ApiResponse(responseCode = "200", description = "La papelera entera, sin páginas", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = TripTrash.Trash.class)))
    TripTrash.Trash list() {
        return trash.list();
    }

    @PostMapping("/{id}/restore")
    @Operation(operationId = "restoreTrip", summary = "Recupera un viaje de la papelera",
            description = "Vuelve privado, con su ruta y sus fotos. No recupera los enlaces ni el sitio en los "
                    + "destacados que tenía. Solo su dueño, tampoco un administrador.")
    @ApiResponse(responseCode = "200", description = "El viaje, con su nueva versión en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = TripService.TripDetails.class)))
    @ApiResponse(responseCode = "404", description = "No está en tu papelera", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripService.TripDetails> restore(@PathVariable UUID id) {
        TripService.TripDetails trip = trash.restore(id);
        return ResponseEntity.ok().eTag(TripService.etag(trip.version())).body(trip);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteTripForever", summary = "Borra del todo un viaje de la papelera",
            description = "No se puede deshacer. Libera su sitio en la cuota; sus fotos se borran más tarde, "
                    + "salvo las que use otro viaje.")
    @ApiResponse(responseCode = "204", description = "Borrado")
    @ApiResponse(responseCode = "404", description = "No está en tu papelera", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    void deleteForever(@PathVariable UUID id) {
        trash.deleteForever(id);
    }
}
