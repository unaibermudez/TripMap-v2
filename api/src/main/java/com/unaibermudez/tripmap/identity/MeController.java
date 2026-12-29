package com.unaibermudez.tripmap.identity;

import com.unaibermudez.tripmap.platform.RateLimitProperties;
import com.unaibermudez.tripmap.platform.RateLimiter;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Tag(name = "me", description = "La cuenta del usuario autenticado")
class MeController {

    static final String USERNAME_CONFLICTS = "Si el nombre de usuario no está disponible, 409 con un `type` que dice "
            + "por qué (`urn:tripmap:problem:username-reserved` o `username-taken`; al cambiarlo, también "
            + "`username-limit`) y el mismo motivo en `errors`, con el puntero `/username`.";

    private final AppUserRepository users;
    private final AccountService accounts;
    private final AuthService auth;
    private final RateLimiter limiter;
    private final RateLimitProperties rateLimit;
    private final MailProperties mail;

    MeController(AppUserRepository users, AccountService accounts, AuthService auth, RateLimiter limiter,
            RateLimitProperties rateLimit, MailProperties mail) {
        this.mail = mail;
        this.users = users;
        this.accounts = accounts;
        this.auth = auth;
        this.limiter = limiter;
        this.rateLimit = rateLimit;
    }

    @GetMapping("/api/v1/me")
    @Operation(operationId = "getMe", summary = "El usuario autenticado")
    @ApiResponse(responseCode = "200", description = "El usuario",
            content = @Content(mediaType = "application/json", schema = @Schema(implementation = MeView.class)))
    @ApiResponse(responseCode = "401", description = "Sin token o con un token no válido",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    MeView me() {
        // El token sigue siendo válido unos minutos aunque la cuenta se haya borrado.
        AppUser user = users.findById(CurrentUser.id())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "La cuenta ya no existe"));
        return view(user);
    }

    @PutMapping("/api/v1/me/profile")
    @Operation(operationId = "updateMyProfile", summary = "Pone o cambia el nombre de usuario y el nombre visible",
            description = "Los dos son públicos y van siempre juntos. El nombre de usuario se guarda en minúsculas. Al "
                    + "cambiarlo, el anterior queda reservado para la cuenta, que puede volver a él; hay un tope de "
                    + Usernames.MAX_FORMER + " anteriores. " + USERNAME_CONFLICTS)
    @ApiResponse(responseCode = "200", description = "El usuario, con los datos nuevos",
            content = @Content(mediaType = "application/json", schema = @Schema(implementation = MeView.class)))
    @ApiResponse(responseCode = "400", description = "Nombre de usuario o nombre no válidos",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "401", description = "Sin token, con un token no válido o con la cuenta ya borrada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "El nombre de usuario no está disponible",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    MeView updateProfile(@Valid @RequestBody ProfileRequest request) {
        return view(accounts.updateProfile(CurrentUser.id(), request.username(), request.displayName()));
    }

    private MeView view(AppUser user) {
        return new MeView(user.getId(), user.getEmail(), user.getUsername(), user.getDisplayName(),
                List.of(user.getRole().name()), user.getEmailVerifiedAt() != null, mail.requireVerifiedEmail());
    }

    @PostMapping("/api/v1/me/verify-email")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @Operation(operationId = "resendVerificationEmail", summary = "Vuelve a mandar el correo de verificación",
            description = "Con un enlace nuevo que anula los anteriores. Si la dirección de correo ya está verificada no manda nada.")
    @ApiResponse(responseCode = "202", description = "Solicitud aceptada", content = @Content)
    @ApiResponse(responseCode = "401", description = "Sin token o con un token no válido",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "429", description = "Demasiadas peticiones; `Retry-After` dice cuánto esperar",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void resendVerification() {
        UUID userId = CurrentUser.id();
        limiter.check("verification-resend", userId.toString(), rateLimit.verificationResend());
        auth.resendVerification(userId);
    }

    @GetMapping("/api/v1/me/export")
    @Operation(operationId = "exportMe", summary = "Todos los datos de la cuenta, en JSON",
            description = "La cuenta, sus viajes con el itinerario y los metadatos de sus fotos. Se descarga como fichero.")
    @ApiResponse(responseCode = "200", description = "El fichero JSON",
            content = @Content(mediaType = "application/json"))
    @ApiResponse(responseCode = "401", description = "Sin token, con un token no válido o con la cuenta ya borrada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    ResponseEntity<Map<String, Object>> export() {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename("tripmap-mis-datos.json").build().toString())
                .contentType(MediaType.APPLICATION_JSON)
                .body(accounts.export(CurrentUser.id()));
    }

    @DeleteMapping("/api/v1/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "deleteMe", summary = "Borra la cuenta y todo lo suyo",
            description = "Irreversible. Borra los viajes, los enlaces, las sesiones y las fotos. Hay que repetir el "
                    + "correo y, si la cuenta tiene contraseña, la contraseña.")
    @ApiResponse(responseCode = "204", description = "Cuenta borrada", content = @Content)
    @ApiResponse(responseCode = "401", description = "Sin token, con un token no válido o con la cuenta ya borrada",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "403", description = "El correo o la contraseña no coinciden",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void delete(@RequestBody DeleteAccountRequest request, HttpServletResponse response) {
        accounts.delete(CurrentUser.id(), request.email(), request.password());
        SessionIssuer.clearCookie(response);
    }

    record DeleteAccountRequest(
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "El correo de la cuenta, para confirmar.")
            String email,
            @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                    description = "La contraseña; solo si la cuenta tiene una.") String password) {
    }

    record ProfileRequest(
            @NotNull(message = "El nombre de usuario es obligatorio")
            @Pattern(regexp = Usernames.PATTERN, message = Usernames.PATTERN_MESSAGE)
            String username,
            @NotNull(message = "El nombre es obligatorio")
            @Size(max = 50, message = "El nombre no puede pasar de 50 caracteres")
            @VisibleText(message = "El nombre tiene que tener algún carácter visible y ninguno de control")
            String displayName) {

        ProfileRequest {
            username = Usernames.normalize(username);
            displayName = displayName == null ? null : displayName.strip();
        }
    }

    record MeView(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String email,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true, example = "ana-viaja",
                    description = "Público. Null si aún no lo ha elegido.") String username,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true, example = "Ana",
                    description = "Público. Null si aún no lo ha elegido.") String displayName,
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "[\"USER\"]") List<String> roles,
            @Schema(requiredMode = RequiredMode.REQUIRED) boolean emailVerified,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Si publicar y subir fotos exigen el correo verificado (403 `email-not-verified`).")
            boolean emailVerificationRequired) {
    }
}
