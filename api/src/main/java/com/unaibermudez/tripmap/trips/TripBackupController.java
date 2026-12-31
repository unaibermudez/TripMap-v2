package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "trip-backup", description = "La versión anterior a los cambios de un asistente")
@RequestMapping("/api/v1/trips/{id}/backup")
class TripBackupController {

    private final TripRestore service;

    TripBackupController(TripRestore service) {
        this.service = service;
    }

    @GetMapping
    @Operation(operationId = "getTripBackup", summary = "Si el viaje tiene una versión anterior que restaurar",
            description = "La que se guarda antes de que un asistente cambie lo último que escribió la persona. "
                    + "Caduca a los 30 días.")
    @ApiResponse(responseCode = "200", description = "Cuándo se guardó, o `savedAt` nulo si no hay", content = @Content(
            mediaType = "application/json", schema = @Schema(implementation = TripRestore.BackupInfo.class)))
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no editar", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    TripRestore.BackupInfo get(@PathVariable UUID id) {
        return service.find(id);
    }

    @PostMapping("/restore")
    @Operation(operationId = "restoreTripBackup", summary = "Restaura la versión anterior de un viaje",
            description = "Vuelven la ruta, el título, la descripción y la fecha de inicio; no cambia quién lo ve. "
                    + "La versión actual pasa a ser la copia, así que restaurar otra vez lo deshace. Exige "
                    + "`If-Match` con el ETag del viaje (`\"<version>\"`).")
    @ApiResponse(responseCode = "200", description = "Restaurado, con la nueva versión en el ETag",
            headers = @Header(name = HttpHeaders.ETAG, schema = @Schema(type = "string")), content = @Content(
                    mediaType = "application/json", schema = @Schema(implementation = TripRestore.Restored.class)))
    @ApiResponse(responseCode = "403", description = "Lo puedes leer pero no editar", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe o no lo puedes leer, o no tiene versión anterior "
            + "(`backup-not-found`)", content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "412", description = "La versión de `If-Match` no es la actual", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "422", description = "La copia ya no cumple las reglas de una ruta", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "428", description = "Falta `If-Match`", content = @Content(
            mediaType = "application/problem+json", schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<TripRestore.Restored> restore(@PathVariable UUID id,
            @Parameter(description = "El ETag de la última lectura") @RequestHeader(value = HttpHeaders.IF_MATCH,
                    required = false) String ifMatch) {
        TripRestore.Restored restored = service.restore(id, ifMatch);
        return ResponseEntity.ok().eTag(TripService.etag(restored.version())).body(restored);
    }
}
