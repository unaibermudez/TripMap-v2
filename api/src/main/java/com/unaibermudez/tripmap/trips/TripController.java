package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.net.URI;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@Tag(name = "trips", description = "Mis viajes: alta, metadatos y borrado")
@RequestMapping("/api/v1/trips")
class TripController {

    static final String MERGE_PATCH_JSON = "application/merge-patch+json";

    private final TripService service;
    private final TripTrash trash;

    TripController(TripService service, TripTrash trash) {
        this.service = service;
        this.trash = trash;
    }

    @GetMapping
    @Operation(operationId = "listMyTrips", summary = "Los viajes del usuario, del último cambiado al primero")
    @ApiResponse(responseCode = "200", description = "Una página de viajes", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = TripService.TripPage.class)))
    @ApiResponse(responseCode = "400", description = "Página o tamaño fuera de rango", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    TripService.TripPage list(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        return service.listMine(page, size);
    }

    @PostMapping
    @Operation(operationId = "createTrip", summary = "Crea un viaje vacío",
            description = "El slug sale del título; si ya existe, lleva un sufijo numérico. La ruta se "
                    + "rellena después con su propio endpoint.")
    @ApiResponse(responseCode = "201", description = "El viaje creado, con su versión en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = TripService.TripDetails.class)))
    @ApiResponse(responseCode = "400", description = "Datos no válidos",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "Cuota de viajes de la cuenta agotada (`quota-exceeded`)",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripService.TripDetails> create(@Valid @RequestBody TripService.CreateTripRequest request) {
        TripService.TripDetails trip = service.create(request);
        return ResponseEntity.created(URI.create("/api/v1/trips/" + trip.id()))
                .eTag(TripService.etag(trip.version()))
                .body(trip);
    }

    @PostMapping("/{id}/duplicate")
    @Operation(operationId = "duplicateTrip", summary = "Copia un viaje que puedes leer como un viaje tuyo",
            description = "De una idea de viaje se copia todo, textos incluidos. De cualquier otro viaje, aunque sea tuyo, "
                    + "solo la ruta: los capítulos con su nombre y su color, y las paradas con su nombre, país, "
                    + "punto, días y forma de llegar. Las fotos, las descripciones, los subtítulos y el relato se "
                    + "quedan en el original; el título de cada parada pasa a ser su nombre. La fecha del original "
                    + "nunca se copia. "
                    + "El viaje nuevo es privado, con la fecha de inicio que se pide, y "
                    + "recuerda de qué viaje se copió. Cuenta para la cuota de viajes. El slug sale del título.")
    @ApiResponse(responseCode = "201", description = "El viaje nuevo, con su versión en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = TripService.TripDetails.class)))
    @ApiResponse(responseCode = "400", description = "Datos no válidos", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "Cuota de viajes de la cuenta agotada (`quota-exceeded`)",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripService.TripDetails> duplicate(@PathVariable UUID id,
            @Valid @RequestBody TripService.DuplicateTripRequest request) {
        TripService.TripDetails trip = service.duplicate(id, request);
        return ResponseEntity.created(URI.create("/api/v1/trips/" + trip.id()))
                .eTag(TripService.etag(trip.version()))
                .body(trip);
    }

    @GetMapping("/{id}")
    @Operation(operationId = "getTrip", summary = "Los metadatos de un viaje")
    @ApiResponse(responseCode = "200", description = "El viaje, con su versión en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = TripService.TripDetails.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripService.TripDetails> get(@PathVariable UUID id) {
        return withEtag(service.get(id));
    }

    @PatchMapping(value = "/{id}", consumes = {MERGE_PATCH_JSON, "application/json"})
    @Operation(operationId = "updateTrip", summary = "Cambia los metadatos de un viaje",
            description = "JSON Merge Patch (RFC 7396): un campo ausente no cambia y `null` vacía `description` "
                    + "o `startDate`. Exige `If-Match` con el ETag del viaje (`\"<version>\"`; se acepta "
                    + "también `W/\"<version>\"`).")
    @io.swagger.v3.oas.annotations.parameters.RequestBody(required = true, content = @Content(
            mediaType = MERGE_PATCH_JSON, schema = @Schema(implementation = TripService.TripPatch.class)))
    @ApiResponse(responseCode = "200", description = "El viaje cambiado, con su nueva versión en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = TripService.TripDetails.class)))
    @ApiResponse(responseCode = "400", description = "Datos no válidos, con un JSON Pointer por error",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no editar, `featured` sin ser "
            + "administrador, o publicar sin el correo verificado (`email-not-verified`) o un viaje retirado por un "
            + "administrador (`trip-withdrawn`)", content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "412", description = "La versión de `If-Match` no es la actual", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "428", description = "Falta `If-Match`", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripService.TripDetails> update(@PathVariable UUID id,
            @Parameter(description = "El ETag de la última lectura") @RequestHeader(value = HttpHeaders.IF_MATCH,
                    required = false) String ifMatch,
            @RequestBody JsonNode patch) {
        return withEtag(service.update(id, ifMatch, patch));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteTrip", summary = "Manda un viaje a la papelera",
            description = "Deja de existir para todo lo demás y pierde sus enlaces. Su dueño lo puede recuperar "
                    + "(`restoreTrip`) hasta que cumple el plazo; mientras tanto cuenta en su cuota.")
    @ApiResponse(responseCode = "204", description = "En la papelera")
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no borrar", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    void delete(@PathVariable UUID id) {
        trash.trash(id);
    }

    private static ResponseEntity<TripService.TripDetails> withEtag(TripService.TripDetails trip) {
        return ResponseEntity.ok().eTag(TripService.etag(trip.version())).body(trip);
    }
}
