package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "public", description = "Lectura de viajes públicos, sin sesión")
@RequestMapping("/api/v1/public/catalog")
class CatalogController {

    private final CatalogService service;

    CatalogController(CatalogService service) {
        this.service = service;
    }

    @GetMapping
    @Operation(operationId = "getCatalog", summary = "El catálogo de la portada",
            description = "Los viajes públicos destacados por un administrador: los viajes hechos y los itinerarios.")
    @ApiResponse(responseCode = "200", description = "El catálogo", content = @Content(mediaType = "application/json",
            schema = @Schema(implementation = CatalogService.Catalog.class)))
    ResponseEntity<CatalogService.Catalog> catalog() {
        // Un minuto de caché: destacar o quitar un viaje se nota casi al momento y la portada no pesa en la base.
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(1)).cachePublic())
                .body(service.catalog());
    }
}
