package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Tag(name = "me", description = "La cuenta del usuario autenticado")
class MeController {

    private final AppUserRepository users;

    MeController(AppUserRepository users) {
        this.users = users;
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
        return new MeView(user.getId(), user.getEmail(), List.of(user.getRole().name()),
                user.getEmailVerifiedAt() != null);
    }

    record MeView(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String email,
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "[\"USER\"]") List<String> roles,
            @Schema(requiredMode = RequiredMode.REQUIRED) boolean emailVerified) {
    }
}
