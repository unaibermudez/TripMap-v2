package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.CurrentUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "me", description = "La cuenta del usuario autenticado")
@RequestMapping("/api/v1/me/highlights")
class HighlightController {

    private final ProfileHighlights highlights;

    HighlightController(ProfileHighlights highlights) {
        this.highlights = highlights;
    }

    @Schema(name = "ProfileHighlights")
    record Highlights(
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Ids de viajes, en el orden en que salen.")
            @NotNull(message = "La lista de viajes es obligatoria")
            @Size(max = ProfileHighlights.MAX, message = "Como mucho dos destacados")
            List<@NotNull(message = "Falta el id del viaje") UUID> tripIds) {
    }

    @GetMapping
    @Operation(operationId = "getMyHighlights", summary = "Los destacados de tu perfil",
            description = "Solo los que se están enseñando: uno que ya no es público no sale.")
    @ApiResponse(responseCode = "200", description = "Los destacados", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = Highlights.class)))
    @ApiResponse(responseCode = "401", description = "Sin token o con un token no válido", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    Highlights get() {
        return new Highlights(highlights.visible(CurrentUser.id()));
    }

    @PutMapping
    @Operation(operationId = "updateMyHighlights", summary = "Cambia los destacados de tu perfil",
            description = "Sustituye la lista: hasta dos viajes tuyos y públicos; vacía los quita. Un viaje ajeno, "
                    + "inexistente o no público da el mismo error `not-eligible` en `/tripIds/{n}`.")
    @ApiResponse(responseCode = "200", description = "Los destacados guardados", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = Highlights.class)))
    @ApiResponse(responseCode = "400", description = "Más de dos, repetidos o que no se pueden destacar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "401", description = "Sin token o con un token no válido", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    Highlights put(@Valid @RequestBody Highlights request) {
        highlights.replace(CurrentUser.id(), request.tripIds());
        return new Highlights(request.tripIds());
    }
}
