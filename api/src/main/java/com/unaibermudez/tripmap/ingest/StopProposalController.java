package com.unaibermudez.tripmap.ingest;

import com.unaibermudez.tripmap.trips.ItineraryStops;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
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
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Tag(name = "stop-proposals", description = "Paradas propuestas a partir de las fotos de un viaje")
@RequestMapping("/api/v1/trips/{id}/stop-proposals")
class StopProposalController {

    private final StopProposals proposals;

    StopProposalController(StopProposals proposals) {
        this.proposals = proposals;
    }

    @PostMapping
    @Operation(operationId = "requestStopProposals", summary = "Genera las propuestas de parada del viaje",
            description = "Agrupa las fotos del viaje por lugar y tiempo, pone nombre a cada grupo y guarda "
                    + "una propuesta por grupo, en segundo plano. Responde 202 con el lote en PENDING; "
                    + "consúltalo con GET hasta que esté READY. Volver a pedirlo reutiliza el lote: se "
                    + "reemplazan las propuestas PENDING y se conservan las aceptadas y descartadas. "
                    + "Solo quien puede editar el viaje.")
    @ApiResponse(responseCode = "202", description = "El lote, en PENDING", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = StopProposalView.class)))
    @ApiResponse(responseCode = "403", description = "Puedes leer el viaje pero no editarlo", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<StopProposalView> request(@PathVariable UUID id) {
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(proposals.request(id));
    }

    @GetMapping
    @Operation(operationId = "getStopProposals", summary = "Las propuestas de parada del viaje",
            description = "El lote vivo con sus propuestas en orden cronológico y el recuento de fotos sin GPS "
                    + "y de ruido. Las fotos borradas no salen en `photoIds`, y una propuesta pendiente que se "
                    + "ha quedado sin fotos no sale. Solo quien puede editar el viaje: la posición de las fotos "
                    + "es privada.")
    @ApiResponse(responseCode = "200", description = "El lote", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = StopProposalView.class)))
    @ApiResponse(responseCode = "403", description = "Puedes leer el viaje pero no editarlo", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe, no lo puedes leer o aún no se han pedido "
            + "propuestas", content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    StopProposalView get(@PathVariable UUID id) {
        proposals.requireEditable(id);
        return proposals.findByTrip(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Aún no hay propuestas"));
    }

    @PostMapping("/{proposalId}/accept")
    @Operation(operationId = "acceptStopProposal", summary = "Acepta una propuesta, corrigiéndola si hace falta",
            description = "Añade una parada al itinerario con el nombre, el país, la posición y las fotos que "
                    + "sigan existiendo de la propuesta (hasta 50), y la deja ACCEPTED, todo a la vez. El cuerpo, "
                    + "opcional, corrige campos. Va al capítulo indicado o al último (si no hay, se crea uno); "
                    + "dentro, antes de la primera parada de otra propuesta aceptada con hora posterior, o al "
                    + "final. El día sale de la hora de la primera foto y la fecha de inicio del viaje; sin ellas, "
                    + "el de la parada anterior. Exige `If-Match` con el ETag del itinerario, como el PUT.")
    @io.swagger.v3.oas.annotations.parameters.RequestBody(required = false, content = @Content(
            mediaType = "application/json",
            schema = @Schema(implementation = StopProposalDecision.Correction.class)))
    @ApiResponse(responseCode = "200", description = "La parada creada y el itinerario, con la nueva versión en "
            + "el ETag", headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")),
            content = @Content(mediaType = "application/json",
                    schema = @Schema(implementation = StopProposalDecision.Accepted.class)))
    @ApiResponse(responseCode = "403", description = "Puedes leer el viaje pero no editarlo", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe el viaje o la propuesta, no lo puedes leer o a la "
            + "propuesta ya no le queda ninguna foto", content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "La propuesta ya está aceptada o descartada", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "412", description = "La versión de `If-Match` no es la actual", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "422", description = "La parada incumple las reglas del itinerario, con un JSON "
            + "Pointer por error: al campo del cuerpo (`/name`, `/lat`...) si es de la parada nueva",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "428", description = "Falta `If-Match`", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<StopProposalDecision.Accepted> accept(@PathVariable UUID id, @PathVariable UUID proposalId,
            @Parameter(description = "El ETag del itinerario") @RequestHeader(value = HttpHeaders.IF_MATCH,
                    required = false) String ifMatch,
            @RequestBody(required = false) StopProposalDecision.Correction correction) {
        ItineraryStops.Added added = proposals.accept(id, proposalId, ifMatch, correction);
        return ResponseEntity.ok().eTag(added.etag())
                .body(new StopProposalDecision.Accepted(added.stopId(), added.document()));
    }

    @PostMapping("/{proposalId}/discard")
    @Operation(operationId = "discardStopProposal", summary = "Descarta una propuesta",
            description = "La deja DISCARDED; no toca el itinerario ni pide `If-Match`. Regenerar las propuestas "
                    + "no la vuelve a proponer.")
    @ApiResponse(responseCode = "204", description = "Descartada")
    @ApiResponse(responseCode = "403", description = "Puedes leer el viaje pero no editarlo", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe el viaje o la propuesta, o no lo puedes leer",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "La propuesta ya está aceptada o descartada", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<Void> discard(@PathVariable UUID id, @PathVariable UUID proposalId) {
        proposals.discard(id, proposalId);
        return ResponseEntity.noContent().build();
    }
}
