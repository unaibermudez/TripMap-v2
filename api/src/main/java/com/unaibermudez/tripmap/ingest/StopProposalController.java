package com.unaibermudez.tripmap.ingest;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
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
                    + "y de ruido. Solo quien puede editar el viaje: la posición de las fotos es privada.")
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
}
