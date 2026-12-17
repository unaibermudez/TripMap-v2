package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "itinerary", description = "El itinerario de un viaje como documento")
@RequestMapping("/api/v1/trips/{id}")
class ItineraryController {

    /**
     * Solo documenta el cuerpo del PUT: es {@link ItineraryDocument} salvo que
     * el id de un capítulo nuevo va vacío. El cuerpo se lee como
     * {@link ItineraryDocument}, que ya lo admite nulo.
     */
    @Schema(name = "ItineraryInput", description = "El itinerario que se guarda. Las paradas llevan su UUID, creado "
            + "en el cliente; los capítulos nuevos van sin id.")
    record ItineraryInput(@Schema(requiredMode = RequiredMode.REQUIRED) List<ChapterInput> chapters) {
    }

    @Schema(name = "ChapterInput", description = "Un capítulo del documento de entrada.")
    record ChapterInput(
            @Schema(nullable = true, description = "El id de un capítulo que ya existe en el viaje; sin id, el "
                    + "servidor crea uno.") UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(nullable = true) String subtitle,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Color hex de 6 dígitos.",
                    example = "#2a7f62") String color,
            @Schema(requiredMode = RequiredMode.REQUIRED) List<ItineraryDocument.StopDoc> stops) {
    }

    private final ItineraryService service;
    private final PublicTripService views;
    private final TripAccessPolicy policy;

    ItineraryController(ItineraryService service, PublicTripService views, TripAccessPolicy policy) {
        this.service = service;
        this.views = views;
        this.policy = policy;
    }

    @GetMapping(value = "/geometry", produces = "application/geo+json")
    @Operation(operationId = "getTripGeometry", summary = "Los tramos de un viaje como GeoJSON",
            description = "Como la pública, pero para quien puede leer el viaje aunque sea privado.")
    @ApiResponse(responseCode = "200", description = "La geometría", content = @Content(
            mediaType = "application/geo+json", schema = @Schema(implementation = TripGeometry.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @Transactional(readOnly = true)
    public TripGeometry geometry(@PathVariable UUID id) {
        return views.geometry(policy.requireReadable(id)).featureCollection();
    }

    @GetMapping("/suggested-order")
    @Operation(operationId = "getSuggestedOrder", summary = "Un orden de paradas más corto, por capítulo",
            description = "Vecino más cercano y 2-opt en línea recta dentro de cada capítulo, con la primera parada "
                    + "de cada capítulo fija. Los capítulos conservan su orden y cada parada se queda en el suyo. "
                    + "Las distancias son las del recorrido completo. No modifica el viaje: para aplicarlo hay que "
                    + "guardar el itinerario con PUT e If-Match. Basta con poder leer el viaje, porque no cambia nada.")
    @ApiResponse(responseCode = "200", description = "El orden sugerido y las distancias", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = SuggestedOrder.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @Transactional(readOnly = true)
    public SuggestedOrder suggestedOrder(@PathVariable UUID id) {
        List<StopOrdering.Point> current = new ArrayList<>();
        List<StopOrdering.Point> suggested = new ArrayList<>();
        List<SuggestedOrder.ChapterOrder> chapters = new ArrayList<>();
        for (Chapter chapter : policy.requireReadable(id).getChapters()) {
            List<Stop> stops = chapter.getStops();
            List<StopOrdering.Point> points = stops.stream()
                    .map(stop -> new StopOrdering.Point(stop.getPoint().getY(), stop.getPoint().getX())).toList();
            List<Integer> order = StopOrdering.suggest(points).order();
            current.addAll(points);
            order.forEach(i -> suggested.add(points.get(i)));
            chapters.add(new SuggestedOrder.ChapterOrder(chapter.getId(),
                    order.stream().map(i -> stops.get(i).getId()).toList()));
        }
        return new SuggestedOrder(chapters, Math.round(StopOrdering.pathLength(current)),
                Math.round(StopOrdering.pathLength(suggested)));
    }

    @GetMapping("/itinerary")
    @Operation(operationId = "getItinerary", summary = "El itinerario de un viaje")
    @ApiResponse(responseCode = "200", description = "El documento, con la versión del viaje en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = ItineraryDocument.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<ItineraryDocument> get(@PathVariable UUID id) {
        return withEtag(service.get(id));
    }

    @PutMapping(value = "/itinerary", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Operation(operationId = "replaceItinerary", summary = "Sustituye el itinerario de un viaje",
            description = "El documento entero, aplicado por ids: una parada con un id que ya existe se "
                    + "actualiza, una nueva se crea y la que falta se borra. Los tramos calculados cuya llegada "
                    + "cambia se descartan. Exige `If-Match` con el ETag del viaje (`\"<version>\"`) y sube "
                    + "la versión.")
    @io.swagger.v3.oas.annotations.parameters.RequestBody(required = true, content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = ItineraryInput.class)))
    @ApiResponse(responseCode = "200", description = "El documento guardado, con la nueva versión en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = ItineraryDocument.class)))
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no editar", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "412", description = "La versión de `If-Match` no es la actual", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "413", description = "El cuerpo pasa de 2 MB", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "422", description = "El documento incumple las reglas, con un JSON Pointer por "
            + "error", content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "428", description = "Falta `If-Match`", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<ItineraryDocument> replace(@PathVariable UUID id,
            @Parameter(description = "El ETag de la última lectura") @RequestHeader(value = HttpHeaders.IF_MATCH,
                    required = false) String ifMatch,
            @RequestBody ItineraryDocument document) {
        return withEtag(service.replace(id, ifMatch, document));
    }

    private static ResponseEntity<ItineraryDocument> withEtag(ItineraryService.Saved saved) {
        return ResponseEntity.ok().eTag(TripService.etag(saved.version())).body(saved.document());
    }
}
