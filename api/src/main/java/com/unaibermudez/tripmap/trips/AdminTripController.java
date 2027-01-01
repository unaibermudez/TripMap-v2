package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Los viajes publicados, para retirarlos, y los retirados, para permitir que se vuelvan a publicar. Solo ADMIN: lo exige {@code SecurityConfig} para {@code /api/v1/admin/**}. */
@RestController
@RequestMapping("/api/v1/admin/trips")
@Validated
@Tag(name = "admin")
class AdminTripController {

    private final TripRepository trips;

    AdminTripController(TripRepository trips) {
        this.trips = trips;
    }

    @GetMapping
    @Transactional(readOnly = true)
    @Operation(operationId = "adminListPublishedTrips",
            summary = "Los viajes que no son privados (con enlace o públicos), los últimos tocados primero",
            description = "Con `withdrawn`, los retirados por un administrador, los últimos primero.")
    @ApiResponse(responseCode = "200", description = "Una página de viajes")
    @ApiResponse(responseCode = "403", description = "No es administrador",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    PublishedTripPage list(@Parameter(description = "Desde 0") @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "false") boolean withdrawn) {
        Page<Trip> result = withdrawn
                ? trips.findByWithdrawnAtIsNotNull(
                        PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "withdrawnAt")))
                : trips.findByVisibilityNot(Trip.Visibility.PRIVATE,
                        PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "updatedAt")));
        return new PublishedTripPage(result.getContent().stream().map(PublishedTrip::of).toList(), page, size,
                result.getTotalElements());
    }

    @PostMapping("/{id}/unpublish")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "adminUnpublishTrip", summary = "Retira un viaje: lo pasa a privado y lo quita del catálogo",
            description = "Los enlaces compartidos dejan de abrir. Su dueño lo conserva, pero nadie puede volver a "
                    + "publicarlo (403 `trip-withdrawn`) hasta que un administrador lo permita "
                    + "(`adminAllowTripPublishing`).")
    @ApiResponse(responseCode = "204", description = "Viaje retirado (también si ya lo estaba o era privado)", content = @Content)
    @ApiResponse(responseCode = "403", description = "No es administrador",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "El viaje no existe",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void unpublish(@PathVariable UUID id) {
        if (trips.withdraw(id) == 0) {
            requireExists(id);
        }
    }

    @PostMapping("/{id}/allow-publishing")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "adminAllowTripPublishing", summary = "Permite volver a publicar un viaje retirado",
            description = "No lo publica: sigue privado hasta que lo publique su dueño.")
    @ApiResponse(responseCode = "204", description = "Ya se puede publicar (también si no estaba retirado)",
            content = @Content)
    @ApiResponse(responseCode = "403", description = "No es administrador",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "El viaje no existe",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void allowPublishing(@PathVariable UUID id) {
        if (trips.allowPublishing(id) == 0) {
            requireExists(id);
        }
    }

    private void requireExists(UUID id) {
        if (!trips.existsById(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "El viaje no existe");
        }
    }

    record PublishedTrip(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String slug,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Si es una idea de viaje generada por TripMap.") boolean idea,
            @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Visibility visibility,
            @Schema(requiredMode = RequiredMode.REQUIRED) boolean featured,
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID ownerId,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant updatedAt,
            @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                    description = "Cuándo se retiró; nulo si no está retirado.") Instant withdrawnAt) {

        static PublishedTrip of(Trip trip) {
            return new PublishedTrip(trip.getId(), trip.getSlug(), trip.getTitle(), trip.isIdea(),
                    trip.getVisibility(), trip.isFeatured(), trip.getOwnerId(), trip.getUpdatedAt(),
                    trip.getWithdrawnAt());
        }
    }

    record PublishedTripPage(
            @Schema(requiredMode = RequiredMode.REQUIRED) List<PublishedTrip> items,
            @Schema(requiredMode = RequiredMode.REQUIRED) int page,
            @Schema(requiredMode = RequiredMode.REQUIRED) int size,
            @Schema(requiredMode = RequiredMode.REQUIRED) long totalItems) {
    }
}
