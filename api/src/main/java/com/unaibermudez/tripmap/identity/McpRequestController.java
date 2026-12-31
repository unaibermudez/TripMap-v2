package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.net.URI;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * La pantalla de «Conectar un asistente». Vive bajo {@code /api/v1/auth} porque es la única ruta que recibe la
 * cookie del refresh; ahí la cadena no pide token, así que cada método empieza por {@link CurrentUser#id()}.
 */
@RestController
@RequestMapping(McpRequestController.PATH)
@Tag(name = "auth")
@SecurityRequirement(name = SecurityOpenApiConfig.SCHEME)
class McpRequestController {

    static final String PATH = "/api/v1/auth/connection-requests";
    static final URI NEEDS_SESSION = URI.create("urn:tripmap:problem:connection-needs-session");

    private final McpRequests requests;

    McpRequestController(McpRequests requests) {
        this.requests = requests;
    }

    @GetMapping("/{id}")
    @Operation(operationId = "openConnectionRequest", summary = "La solicitud de un asistente para conectarse",
            description = "Queda ligada a la primera cuenta que la abre. Caduca a los 10 minutos.")
    @ApiResponse(responseCode = "200", description = "Quién pide conectarse")
    @ApiResponse(responseCode = "401", description = "Sin token, con uno no válido o con la cuenta desactivada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe, ha caducado, ya se usó o la abrió otra cuenta",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    RequestView open(@PathVariable UUID id) {
        return requests.open(CurrentUser.id(), id).map(RequestView::of).orElseThrow(McpRequestController::notFound);
    }

    @PostMapping("/{id}/approve")
    @Operation(operationId = "approveConnectionRequest", summary = "Conecta el asistente",
            description = "Solo una vez, y solo la cuenta que abrió la solicitud. Además del token pide la cookie `"
                    + SessionIssuer.COOKIE + "` de una sesión viva de esa cuenta y la cabecera `"
                    + AuthController.CSRF_HEADER + ": " + AuthController.CSRF_HEADER_VALUE + "`.")
    @ApiResponse(responseCode = "200", description = "A dónde llevar el navegador, con el código de un solo uso")
    @ApiResponse(responseCode = "400", description = "Falta alguno de los dos permisos",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "401", description = "Sin token, con uno no válido o con la cuenta desactivada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "403", description = "Falta la cabecera, o la cookie de una sesión viva de esta cuenta",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe, ha caducado, ya se usó o la abrió otra cuenta",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "La cuenta ya tiene el máximo de asistentes conectados",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    Callback approve(@PathVariable UUID id, @Valid @RequestBody Permissions permissions,
            @Parameter(hidden = true) @CookieValue(name = SessionIssuer.COOKIE, required = false) String cookie,
            @Parameter(in = ParameterIn.HEADER, required = true,
                    schema = @Schema(allowableValues = AuthController.CSRF_HEADER_VALUE))
            @RequestHeader(name = AuthController.CSRF_HEADER, required = false) String requestedWith) {
        // Como en verifyEmail: sin la cabecera anti-CSRF, la cookie no cuenta.
        String session = AuthController.CSRF_HEADER_VALUE.equals(requestedWith) ? cookie : null;
        return requests.approve(CurrentUser.id(), id, session, permissions.publish(), permissions.delete())
                .map(Callback::new).orElseThrow(McpRequestController::notFound);
    }

    @PostMapping("/{id}/cancel")
    @Operation(operationId = "cancelConnectionRequest", summary = "Rechaza la solicitud",
            description = "Solo la cuenta que la abrió.")
    @ApiResponse(responseCode = "200", description = "A dónde llevar el navegador, con `error=access_denied`")
    @ApiResponse(responseCode = "401", description = "Sin token, con uno no válido o con la cuenta desactivada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "No existe, ha caducado, ya se usó o la abrió otra cuenta",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    Callback cancel(@PathVariable UUID id) {
        return requests.cancel(CurrentUser.id(), id).map(Callback::new).orElseThrow(McpRequestController::notFound);
    }

    @ExceptionHandler
    ProblemDetail needsSession(McpRequests.NeedsSessionException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, exception.getMessage());
        problem.setType(NEEDS_SESSION);
        problem.setTitle("Falta entrar con la cuenta");
        return problem;
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "La solicitud no existe o ha caducado");
    }

    @Schema(name = "ConnectionRequestView")
    record RequestView(
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "claude.ai",
                    description = "El dominio del asistente: es de fiar, y va antes que el nombre.")
            String clientHost,
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "Claude",
                    description = "El nombre que se da el propio asistente.") String clientName,
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "claude.ai",
                    description = "El dominio al que vuelve el navegador.") String redirectHost,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Si vuelve a un programa de este mismo ordenador, que podría no ser quien dice.")
            boolean local,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant expiresAt) {

        static RequestView of(McpRequests.Request request) {
            return new RequestView(URI.create(request.clientId()).getHost(), request.clientName(),
                    URI.create(request.redirectUri()).getHost(), McpClients.isLoopback(request.redirectUri()),
                    request.expiresAt());
        }
    }

    @Schema(name = "ConnectionPermissions", description = "Lo que ha marcado la persona, no lo que pide el asistente.")
    record Permissions(
            @NotNull @Schema(description = "Publicar, compartir y editar lo que ya ven otros.") Boolean publish,
            @NotNull @Schema(description = "Mandar viajes a la papelera.") Boolean delete) {
    }

    @Schema(name = "ConnectionCallback")
    record Callback(@Schema(requiredMode = RequiredMode.REQUIRED) String redirectTo) {
    }
}
