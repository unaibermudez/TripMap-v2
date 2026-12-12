package com.unaibermudez.tripmap.geocoding;

import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.platform.RateLimitProperties;
import com.unaibermudez.tripmap.platform.RateLimiter;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.List;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "geocoding", description = "Búsqueda de lugares (proxy de Nominatim con caché)")
@RequestMapping("/api/v1/geocode")
class GeocodeController {

    private final GeocodeService service;
    private final RateLimiter limiter;
    private final RateLimitProperties rateLimits;

    GeocodeController(GeocodeService service, RateLimiter limiter, RateLimitProperties rateLimits) {
        this.service = service;
        this.limiter = limiter;
        this.rateLimits = rateLimits;
    }

    @GetMapping
    @Operation(operationId = "geocode", summary = "Busca lugares por nombre",
            description = "Proxy de Nominatim con caché permanente. Los resultados llevan `coords` como "
                    + "[lng, lat], listas para una parada.")
    @ApiResponse(responseCode = "200", description = "Hasta `limit` lugares; la lista puede estar vacía",
            content = @Content(mediaType = "application/json",
                    array = @ArraySchema(schema = @Schema(implementation = GeocodeResult.class))))
    @ApiResponse(responseCode = "400", description = "`q` o `limit` fuera de rango", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas búsquedas de este usuario", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "503", description = "Nominatim no disponible (`geocoding-unavailable`)",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    List<GeocodeResult> geocode(
            @Parameter(description = "Texto a buscar, de 2 a 200 caracteres una vez recortado.", required = true)
            @RequestParam(required = false) String q,
            @Parameter(description = "Máximo de resultados, de 1 a 10.", schema = @Schema(defaultValue = "5"))
            @RequestParam(required = false) Integer limit) {
        limiter.check("geocode", CurrentUser.id().toString(), rateLimits.geocode());
        return service.search(q, limit);
    }
}
