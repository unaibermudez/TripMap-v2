package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Los asistentes conectados a la cuenta. Funciona también con el servidor MCP apagado, para poder revocarlos. */
@RestController
@RequestMapping("/api/v1/me/connections")
@Tag(name = "me")
class McpConnectionController {

    private final McpConnections connections;

    McpConnectionController(McpConnections connections) {
        this.connections = connections;
    }

    @GetMapping
    @Operation(operationId = "listMyConnections", summary = "Los asistentes conectados a la cuenta",
            description = "Solo los que siguen teniendo acceso, el más reciente primero.")
    @ApiResponse(responseCode = "200", description = "Las conexiones")
    @ApiResponse(responseCode = "401", description = "Sin token o con un token no válido",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    List<ConnectionView> list() {
        return connections.list(CurrentUser.id()).stream().map(ConnectionView::of).toList();
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "disconnectMyConnection", summary = "Desconecta un asistente",
            description = "Pierde el acceso en su siguiente petición.")
    @ApiResponse(responseCode = "204", description = "Desconectado", content = @Content)
    @ApiResponse(responseCode = "401", description = "Sin token o con un token no válido",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe, ya estaba desconectado o es de otra cuenta",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void disconnect(@PathVariable UUID id) {
        if (!connections.disconnect(CurrentUser.id(), id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "La conexión no existe");
        }
    }

    @Schema(name = "McpConnectionView")
    record ConnectionView(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "https://claude.ai/oauth/mcp-oauth-client-metadata",
                    description = "Dirección https que identifica al asistente; su dominio es de fiar, su nombre no.")
            String clientId,
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "Claude",
                    description = "El nombre que se da el propio asistente.") String clientName,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Si puede publicar y compartir.")
            boolean canPublish,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Si puede mandar viajes a la papelera.")
            boolean canDelete,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant createdAt,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true, description = "Null si aún no se ha usado.")
            Instant lastUsedAt,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Cuándo habrá que volver a conectarlo.")
            Instant expiresAt) {

        static ConnectionView of(McpConnections.Connection connection) {
            return new ConnectionView(connection.id(), connection.clientId(), connection.clientName(),
                    connection.publish(), connection.delete(), connection.createdAt(), connection.lastUsedAt(),
                    connection.expiresAt());
        }
    }
}
