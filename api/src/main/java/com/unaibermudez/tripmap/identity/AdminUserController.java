package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Administración de cuentas. Solo para el rol ADMIN: lo exige {@code SecurityConfig} para todo {@code /api/v1/admin/**}. */
@RestController
@RequestMapping("/api/v1/admin/users")
@Validated
@Tag(name = "admin", description = "Administración mínima: cuentas y viajes publicados")
class AdminUserController {

    private final AppUserRepository users;
    private final ApplicationEventPublisher events;
    private final McpConnections mcpConnections;

    AdminUserController(AppUserRepository users, ApplicationEventPublisher events, McpConnections mcpConnections) {
        this.users = users;
        this.events = events;
        this.mcpConnections = mcpConnections;
    }

    @GetMapping
    @Transactional(readOnly = true)
    @Operation(operationId = "adminListUsers", summary = "Las cuentas, de la más reciente a la más antigua")
    @ApiResponse(responseCode = "200", description = "Una página de cuentas")
    @ApiResponse(responseCode = "403", description = "No es administrador",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    UserPage list(@Parameter(description = "Desde 0") @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "50") @Min(1) @Max(100) int size) {
        Page<AppUser> result = users.findAll(PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt")));
        return new UserPage(result.getContent().stream().map(AdminUser::of).toList(), page, size,
                result.getTotalElements());
    }

    @PostMapping("/{id}/disable")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "adminDisableUser", summary = "Desactiva una cuenta",
            description = "No puede entrar, sus asistentes se desconectan y lo que tenía publicado pasa a "
                    + "privado. El token que ya tuviera sigue "
                    + "valiendo hasta 15 minutos. No se puede desactivar la propia cuenta.")
    @ApiResponse(responseCode = "204", description = "Cuenta desactivada (también si ya lo estaba)", content = @Content)
    @ApiResponse(responseCode = "403", description = "No es administrador",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "La cuenta no existe",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "409", description = "Es la cuenta del propio administrador",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void disable(@PathVariable UUID id) {
        if (id.equals(CurrentUser.id())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "No puedes desactivar tu propia cuenta.");
        }
        AppUser user = require(id);
        user.disable(Instant.now());
        users.saveAndFlush(user);
        mcpConnections.revokeAll(id);
        events.publishEvent(new AccountDisabled(id));
    }

    @PostMapping("/{id}/enable")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(operationId = "adminEnableUser", summary = "Reactiva una cuenta",
            description = "Vuelve a poder entrar. Sus viajes siguen privados, los republica ella, y sus "
                    + "asistentes, desconectados.")
    @ApiResponse(responseCode = "204", description = "Cuenta reactivada (también si ya lo estaba)", content = @Content)
    @ApiResponse(responseCode = "403", description = "No es administrador",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    @ApiResponse(responseCode = "404", description = "La cuenta no existe",
            content = @Content(mediaType = "application/problem+json",
                    schema = @Schema(implementation = ProblemDetail.class)))
    void enable(@PathVariable UUID id) {
        AppUser user = require(id);
        user.enable();
        users.saveAndFlush(user);
    }

    private AppUser require(UUID id) {
        return users.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "La cuenta no existe"));
    }

    record AdminUser(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String email,
            @Schema(requiredMode = RequiredMode.REQUIRED, example = "USER") String role,
            @Schema(requiredMode = RequiredMode.REQUIRED) boolean emailVerified,
            @Schema(requiredMode = RequiredMode.REQUIRED) boolean disabled,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant createdAt) {

        static AdminUser of(AppUser user) {
            return new AdminUser(user.getId(), user.getEmail(), user.getRole().name(),
                    user.getEmailVerifiedAt() != null, user.isDisabled(), user.getCreatedAt());
        }
    }

    record UserPage(
            @Schema(requiredMode = RequiredMode.REQUIRED) List<AdminUser> items,
            @Schema(requiredMode = RequiredMode.REQUIRED) int page,
            @Schema(requiredMode = RequiredMode.REQUIRED) int size,
            @Schema(requiredMode = RequiredMode.REQUIRED) long totalItems) {
    }
}
