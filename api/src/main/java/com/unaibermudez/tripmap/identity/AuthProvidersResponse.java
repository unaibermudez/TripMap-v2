package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;

@Schema(description = "Formas de entrar además de correo y contraseña, y qué está abierto")
record AuthProvidersResponse(
        @Schema(requiredMode = RequiredMode.REQUIRED,
                description = "Si está activo el acceso con Google (`GET /oauth2/authorization/google`)")
        boolean google,
        @Schema(requiredMode = RequiredMode.REQUIRED,
                description = "Si se pueden crear cuentas nuevas, con contraseña o con Google")
        boolean registration,
        @Schema(requiredMode = RequiredMode.REQUIRED,
                description = "Si se pueden conectar asistentes de IA")
        boolean mcp) {
}
