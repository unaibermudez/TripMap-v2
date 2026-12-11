package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "auth", description = "Registro y login")
@RequestMapping("/api/v1/auth")
class AuthController {

    static final URI INVALID_CREDENTIALS = URI.create("urn:tripmap:problem:invalid-credentials");

    private final AuthService auth;
    private final SessionIssuer sessions;

    AuthController(AuthService auth, SessionIssuer sessions) {
        this.auth = auth;
        this.sessions = sessions;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Operation(operationId = "register", summary = "Alta con email y contraseña",
            description = "Responde 202 tanto si la cuenta se crea como si el email ya existía, para no revelar "
                    + "qué emails tienen cuenta. Después se entra con `/login`.")
    @ApiResponse(responseCode = "202", description = "Solicitud aceptada", content = @Content)
    @ApiResponse(responseCode = "400", description = "Email o contraseña no válidos",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void register(@Valid @RequestBody Credentials.RegisterRequest request) {
        auth.register(request);
    }

    @PostMapping("/login")
    @Operation(operationId = "login", summary = "Login con email y contraseña")
    @ApiResponse(responseCode = "200", description = "Token de acceso",
            content = @Content(mediaType = "application/json",
                    schema = @Schema(implementation = AccessTokenResponse.class)))
    @ApiResponse(responseCode = "400", description = "Petición mal formada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "401", description = "Email o contraseña incorrectos, o cuenta desactivada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    AccessTokenResponse login(@Valid @RequestBody Credentials.LoginRequest request) {
        return sessions.issue(auth.login(request));
    }

    /** El mismo error para email inexistente, contraseña incorrecta, cuenta sin contraseña o desactivada. */
    @ExceptionHandler(AuthService.InvalidCredentialsException.class)
    ProblemDetail invalidCredentials(AuthService.InvalidCredentialsException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.UNAUTHORIZED, exception.getMessage());
        problem.setType(INVALID_CREDENTIALS);
        problem.setTitle("Credenciales incorrectas");
        return problem;
    }
}
