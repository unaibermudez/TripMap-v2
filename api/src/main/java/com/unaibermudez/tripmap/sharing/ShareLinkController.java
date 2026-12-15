package com.unaibermudez.tripmap.sharing;

import com.unaibermudez.tripmap.trips.SharedTrips;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Los enlaces compartidos de un viaje. Solo los gestiona quien puede editarlo. */
@RestController
@Tag(name = "sharing", description = "Enlaces para compartir un viaje sin cuenta")
@RequestMapping("/api/v1/trips/{id}/share-links")
class ShareLinkController {

    private final SharedTrips trips;
    private final ShareLinkService service;

    ShareLinkController(SharedTrips trips, ShareLinkService service) {
        this.trips = trips;
        this.service = service;
    }

    @GetMapping
    @Operation(operationId = "listShareLinks", summary = "Los enlaces de un viaje, del último al primero",
            description = "Incluye los caducados y los revocados, con su estado. Nunca devuelve el token.")
    @ApiResponse(responseCode = "200", description = "Los enlaces", content = @Content(mediaType = "application/json",
            array = @ArraySchema(schema = @Schema(implementation = ShareLinkService.ShareLinkView.class))))
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no editar", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    List<ShareLinkService.ShareLinkView> list(@PathVariable UUID id) {
        trips.requireEditable(id);
        return service.list(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(operationId = "createShareLink", summary = "Crea un enlace",
            description = "Devuelve el token una sola vez: del enlace solo se guarda su huella (SHA-256).")
    @ApiResponse(responseCode = "201", description = "El enlace y su token", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = ShareLinkService.CreatedShareLink.class)))
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no editar", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "El viaje ya tiene 20 enlaces activos", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ShareLinkService.CreatedShareLink create(@PathVariable UUID id,
            @Valid @RequestBody ShareLinkService.CreateShareLinkRequest request) {
        trips.requireEditable(id);
        return service.create(id, request.expiry());
    }

    @DeleteMapping("/{linkId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "revokeShareLink", summary = "Revoca un enlace",
            description = "Deja de abrir en la siguiente petición. Revocar uno ya revocado no falla.")
    @ApiResponse(responseCode = "204", description = "Revocado")
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no editar", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "El viaje o el enlace no existen", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    void revoke(@PathVariable UUID id, @PathVariable UUID linkId) {
        trips.requireEditable(id);
        service.revoke(id, linkId);
    }
}
