package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Tag(name = "public", description = "Lectura de viajes públicos, sin sesión")
class PublicProfileController {

    private final PublicProfileService service;

    PublicProfileController(PublicProfileService service) {
        this.service = service;
    }

    @GetMapping("/api/v1/public/users/{username}")
    @Operation(operationId = "getPublicProfile", summary = "El perfil público de una persona",
            description = "El usuario no distingue mayúsculas. Las cifras y los viajes salen solo de sus viajes "
                    + "públicos (hechos e itinerarios). `page` y `size` paginan `trips`.")
    @ApiResponse(responseCode = "200", description = "El perfil", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = PublicProfileService.PublicProfile.class)))
    @ApiResponse(responseCode = "400", description = "Página o tamaño fuera de rango", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No hay un perfil con ese usuario", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<PublicProfileService.PublicProfile> profile(@PathVariable String username,
            @RequestParam(defaultValue = "0") @Min(0) @Max(TripCards.MAX_PAGE) int page,
            @RequestParam(defaultValue = "24") @Min(1) @Max(TripCards.MAX_SIZE) int size) {
        PublicProfileService.PublicProfile profile = service.find(username, page, size)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Perfil no encontrado"));
        return ResponseEntity.ok().cacheControl(TripCards.CACHE).body(profile);
    }
}
