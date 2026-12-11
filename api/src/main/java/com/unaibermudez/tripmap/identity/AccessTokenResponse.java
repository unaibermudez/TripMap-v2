package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;

@Schema(description = "Token de acceso. El cliente lo guarda solo en memoria.")
record AccessTokenResponse(
        @Schema(requiredMode = RequiredMode.REQUIRED,
                description = "JWT RS256 para la cabecera `Authorization: Bearer`") String accessToken,
        @Schema(requiredMode = RequiredMode.REQUIRED, description = "Segundos hasta que caduca", example = "900")
        long expiresIn,
        @Schema(requiredMode = RequiredMode.REQUIRED, allowableValues = "Bearer") String tokenType) {

    static AccessTokenResponse bearer(String accessToken, long expiresIn) {
        return new AccessTokenResponse(accessToken, expiresIn, "Bearer");
    }
}
