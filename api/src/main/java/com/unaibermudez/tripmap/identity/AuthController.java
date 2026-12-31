package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import com.unaibermudez.tripmap.platform.RateLimitProperties;
import com.unaibermudez.tripmap.platform.RateLimiter;
import jakarta.validation.Valid;
import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Tag(name = "auth", description = "Registro, login, sesión y recuperación de la cuenta")
@RequestMapping("/api/v1/auth")
class AuthController {

    static final URI INVALID_CREDENTIALS = URI.create("urn:tripmap:problem:invalid-credentials");
    static final URI INVALID_REFRESH_TOKEN = URI.create("urn:tripmap:problem:invalid-refresh-token");
    static final URI REGISTRATION_CLOSED = URI.create("urn:tripmap:problem:registration-closed");
    static final URI MISSING_CSRF_HEADER = URI.create("urn:tripmap:problem:missing-csrf-header");
    static final URI INVALID_EMAIL_TOKEN = URI.create("urn:tripmap:problem:invalid-email-token");
    static final URI VERIFICATION_NEEDS_SESSION = URI.create("urn:tripmap:problem:verification-needs-session");

    /**
     * Cabecera obligatoria en las operaciones que usan la cookie. Un formulario
     * de otra web no puede ponerla, y un {@code fetch} de otro origen que la
     * ponga necesita un preflight de CORS que la API no concede (ADR 0004).
     */
    static final String CSRF_HEADER = "X-Requested-With";
    static final String CSRF_HEADER_VALUE = "tripmap";

    private final AuthService auth;
    private final SessionIssuer sessions;
    private final RegistrationProperties registration;
    private final GoogleProperties google;
    private final McpProperties mcp;
    private final RateLimiter limiter;
    private final RateLimitProperties rateLimit;

    AuthController(AuthService auth, SessionIssuer sessions, RegistrationProperties registration,
            GoogleProperties google, McpProperties mcp, RateLimiter limiter, RateLimitProperties rateLimit) {
        this.limiter = limiter;
        this.rateLimit = rateLimit;
        this.auth = auth;
        this.sessions = sessions;
        this.registration = registration;
        this.google = google;
        this.mcp = mcp;
    }

    @GetMapping("/providers")
    @Operation(operationId = "authProviders", summary = "Formas de entrar disponibles",
            description = "Para saber si pintar el botón «Entrar con Google» y si ofrecer crear cuenta o conectar un "
                    + "asistente. El acceso con Google empieza en "
                    + "GET /oauth2/authorization/google, fuera de la API, y vuelve a /auth/callback con la "
                    + "cookie de refresh puesta, o a /login?error=<código>.")
    AuthProvidersResponse providers() {
        return new AuthProvidersResponse(google.enabled(), registration.enabled(), mcp.enabled());
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Operation(operationId = "register", summary = "Alta con correo y contraseña",
            description = "Responde 202 tanto si la cuenta se crea como si el correo ya existía, para no revelar "
                    + "qué correos tienen cuenta. Después se entra con `/login`. Con el registro cerrado, 403. "
                    + "El nombre de usuario se guarda en minúsculas. " + MeController.USERNAME_CONFLICTS)
    @ApiResponse(responseCode = "202", description = "Solicitud aceptada", content = @Content)
    @ApiResponse(responseCode = "400", description = "Correo, contraseña, nombre de usuario o nombre no válidos",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "403", description = "El registro está cerrado",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "El nombre de usuario no está disponible",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas peticiones; `Retry-After` dice cuánto esperar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void register(@Valid @RequestBody Credentials.RegisterRequest request) {
        if (!registration.enabled()) {
            throw new RegistrationClosedException();
        }
        auth.register(request);
    }

    @PostMapping("/login")
    @Operation(operationId = "login", summary = "Login con correo y contraseña",
            description = "Abre una sesión: devuelve el token de acceso y pone la cookie de refresh.")
    @ApiResponse(responseCode = "200", description = "Token de acceso",
            content = @Content(mediaType = "application/json",
                    schema = @Schema(implementation = AccessTokenResponse.class)))
    @ApiResponse(responseCode = "400", description = "Petición mal formada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "401", description = "Correo o contraseña incorrectos, o cuenta desactivada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas peticiones; `Retry-After` dice cuánto esperar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    AccessTokenResponse login(@Valid @RequestBody Credentials.LoginRequest request, HttpServletRequest http,
            HttpServletResponse response) {
        // Además del límite por IP (RateLimitFilter). Los dos de aquí cuentan solo intentos fallidos:
        // si contaran todos, cualquiera podría bloquear la cuenta de otro a base de intentos. El tope por
        // email es alto (frena el ataque a una cuenta desde muchas IP) y el de email más IP, bajo.
        String email = request.email();
        String emailAndIp = email + "|" + http.getRemoteAddr();
        limiter.require("login-email", email, rateLimit.loginEmail());
        limiter.require("login-email-ip", emailAndIp, rateLimit.loginEmailIp());
        AppUser user;
        try {
            user = auth.login(request);
        } catch (AuthService.InvalidCredentialsException e) {
            limiter.spend("login-email", email, rateLimit.loginEmail());
            limiter.spend("login-email-ip", emailAndIp, rateLimit.loginEmailIp());
            throw e;
        }
        return sessions.issue(user, response);
    }

    @PostMapping("/verify-email")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "verifyEmail", summary = "Confirma la dirección de correo con el token del correo",
            description = "El token llega en el enlace del correo de verificación (`/verificar-email?token=`). "
                    + "Es de un solo uso y caduca a las 48 horas. Solo verifica con la cookie `"
                    + SessionIssuer.COOKIE + "` de una sesión de esa misma cuenta y la cabecera `" + CSRF_HEADER
                    + ": " + CSRF_HEADER_VALUE + "`: si no, 403 y el token sigue "
                    + "valiendo para cuando se entre.")
    @ApiResponse(responseCode = "204", description = "Correo verificado", content = @Content)
    @ApiResponse(responseCode = "400", description = "Token mal formado, desconocido, usado o caducado",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "403", description = "No hay una sesión de la cuenta del token",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas peticiones; `Retry-After` dice cuánto esperar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void verifyEmail(@Valid @RequestBody Credentials.EmailTokenRequest request,
            @Parameter(hidden = true) @CookieValue(name = SessionIssuer.COOKIE, required = false) String cookie,
            @Parameter(in = ParameterIn.HEADER, schema = @Schema(allowableValues = CSRF_HEADER_VALUE))
            @RequestHeader(name = CSRF_HEADER, required = false) String requestedWith) {
        // La cookie solo cuenta con la cabecera anti-CSRF; sin ella es como no tener sesión.
        auth.verifyEmail(request.token(), CSRF_HEADER_VALUE.equals(requestedWith) ? cookie : null);
    }

    @PostMapping("/password-reset")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Operation(operationId = "requestPasswordReset", summary = "Pide el correo para restablecer la contraseña",
            description = "Responde 202 exista o no la cuenta, para no revelar qué correos tienen una. Si existe y "
                    + "tiene contraseña, le llega un enlace (`/restablecer?token=`) que caduca en una hora. "
                    + "Si solo entra con Google, le llega un aviso para entrar con Google, sin enlace de "
                    + "restablecimiento.")
    @ApiResponse(responseCode = "202", description = "Solicitud aceptada", content = @Content)
    @ApiResponse(responseCode = "400", description = "Correo no válido",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas peticiones; `Retry-After` dice cuánto esperar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void requestPasswordReset(@Valid @RequestBody Credentials.PasswordResetRequest request) {
        // Además del límite por IP (RateLimitFilter). Cuenta todas las peticiones, exista o no la
        // cuenta, para que nadie llene el buzón de otro y para que el 429 tampoco diga nada.
        limiter.check("password-reset-email", request.email(), rateLimit.passwordResetEmail());
        auth.requestPasswordReset(request.email());
    }

    @PostMapping("/password-reset/confirm")
    @Operation(operationId = "resetPassword", summary = "Pone la contraseña nueva con el token del correo",
            description = "Cierra todas las sesiones de la cuenta y abre una nueva, como `/login`: devuelve el token "
                    + "de acceso y pone la cookie de refresh.")
    @ApiResponse(responseCode = "200", description = "Contraseña cambiada y sesión abierta",
            content = @Content(mediaType = "application/json",
                    schema = @Schema(implementation = AccessTokenResponse.class)))
    @ApiResponse(responseCode = "400", description = "Contraseña no válida, o token mal formado, desconocido, usado "
            + "o caducado", content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas peticiones; `Retry-After` dice cuánto esperar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    AccessTokenResponse resetPassword(@Valid @RequestBody Credentials.NewPasswordRequest request,
            HttpServletResponse response) {
        // La sesión se abre cuando la revocación de las anteriores ya está confirmada.
        return sessions.issue(auth.resetPassword(request), response);
    }

    @PostMapping("/refresh")
    @Operation(operationId = "refresh", summary = "Renueva la sesión",
            description = "Lee el refresh de la cookie `" + SessionIssuer.COOKIE + "`, lo rota y devuelve un token "
                    + "de acceso nuevo. Sin cookie no hay sesión y responde 204. Un 401 sin `Set-Cookie` que borre "
                    + "la cookie es una renovación simultánea desde otra pestaña: basta con reintentar.")
    @ApiResponse(responseCode = "200", description = "Token de acceso nuevo",
            content = @Content(mediaType = "application/json",
                    schema = @Schema(implementation = AccessTokenResponse.class)))
    @ApiResponse(responseCode = "204", description = "No hay sesión: el navegador no trae la cookie",
            content = @Content)
    @ApiResponse(responseCode = "401", description = "La sesión ha caducado o se ha revocado",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "403", description = "Falta la cabecera `X-Requested-With: tripmap`",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas peticiones; `Retry-After` dice cuánto esperar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<AccessTokenResponse> refresh(
            @Parameter(hidden = true) @CookieValue(name = SessionIssuer.COOKIE, required = false) String cookie,
            @Parameter(in = ParameterIn.HEADER, required = true, schema = @Schema(allowableValues = CSRF_HEADER_VALUE))
            @RequestHeader(name = CSRF_HEADER, required = false) String requestedWith,
            HttpServletResponse response) {
        requireCsrfHeader(requestedWith);
        return sessions.refresh(cookie, response)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "logout", summary = "Cierra la sesión",
            description = "Revoca la sesión de la cookie de refresh, si hay, y la borra. Responde 204 siempre.")
    @ApiResponse(responseCode = "204", description = "Sesión cerrada", content = @Content)
    @ApiResponse(responseCode = "403", description = "Falta la cabecera `X-Requested-With: tripmap`",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void logout(
            @Parameter(hidden = true) @CookieValue(name = SessionIssuer.COOKIE, required = false) String cookie,
            @Parameter(in = ParameterIn.HEADER, required = true, schema = @Schema(allowableValues = CSRF_HEADER_VALUE))
            @RequestHeader(name = CSRF_HEADER, required = false) String requestedWith,
            HttpServletResponse response) {
        requireCsrfHeader(requestedWith);
        sessions.close(cookie, response);
    }

    private static void requireCsrfHeader(String value) {
        if (!CSRF_HEADER_VALUE.equals(value)) {
            throw new MissingCsrfHeaderException();
        }
    }

    /** El mismo error para email inexistente, contraseña incorrecta, cuenta sin contraseña o desactivada. */
    @ExceptionHandler(AuthService.InvalidCredentialsException.class)
    ProblemDetail invalidCredentials(AuthService.InvalidCredentialsException exception) {
        return problem(HttpStatus.UNAUTHORIZED, INVALID_CREDENTIALS, "Credenciales incorrectas",
                exception.getMessage());
    }

    @ExceptionHandler(AuthService.InvalidEmailTokenException.class)
    ProblemDetail invalidEmailToken(AuthService.InvalidEmailTokenException exception) {
        return problem(HttpStatus.BAD_REQUEST, INVALID_EMAIL_TOKEN, "Enlace no válido", exception.getMessage());
    }

    @ExceptionHandler(AuthService.VerificationNeedsSessionException.class)
    ProblemDetail verificationNeedsSession(AuthService.VerificationNeedsSessionException exception) {
        return problem(HttpStatus.FORBIDDEN, VERIFICATION_NEEDS_SESSION, "Falta entrar con la cuenta",
                exception.getMessage());
    }

    @ExceptionHandler(SessionIssuer.InvalidRefreshTokenException.class)
    ProblemDetail invalidRefreshToken(SessionIssuer.InvalidRefreshTokenException exception,
            HttpServletResponse response) {
        if (exception.clearCookie()) {
            SessionIssuer.clearCookie(response);
        }
        return problem(HttpStatus.UNAUTHORIZED, INVALID_REFRESH_TOKEN, "Sesión no válida", exception.getMessage());
    }

    @ExceptionHandler(RegistrationClosedException.class)
    ProblemDetail registrationClosed(RegistrationClosedException exception) {
        return problem(HttpStatus.FORBIDDEN, REGISTRATION_CLOSED, "Registro cerrado", exception.getMessage());
    }

    @ExceptionHandler(MissingCsrfHeaderException.class)
    ProblemDetail missingCsrfHeader(MissingCsrfHeaderException exception) {
        return problem(HttpStatus.FORBIDDEN, MISSING_CSRF_HEADER, "Falta la cabecera anti-CSRF",
                exception.getMessage());
    }

    private static ProblemDetail problem(HttpStatus status, URI type, String title, String detail) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(type);
        problem.setTitle(title);
        return problem;
    }

    static class RegistrationClosedException extends RuntimeException {

        RegistrationClosedException() {
            super("Ahora mismo no se pueden crear cuentas nuevas.", null, false, false);
        }
    }

    static class MissingCsrfHeaderException extends RuntimeException {

        MissingCsrfHeaderException() {
            super("Esta operación necesita la cabecera " + CSRF_HEADER + ": " + CSRF_HEADER_VALUE + ".", null, false,
                    false);
        }
    }
}
