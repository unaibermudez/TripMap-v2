package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springdoc.core.customizers.OpenApiCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Esquema Bearer en el contrato. Las operaciones que lo piden salen de las
 * mismas reglas que el filtro de seguridad, así que no hay que anotarlas una
 * a una ni pueden quedar desalineadas.
 */
@Configuration
class SecurityOpenApiConfig {

    static final String SCHEME = "bearer";

    @Bean
    OpenApiCustomizer bearerSecurity() {
        return api -> {
            if (api.getComponents() == null) {
                api.setComponents(new Components());
            }
            api.getComponents().addSecuritySchemes(SCHEME, new SecurityScheme()
                    .type(SecurityScheme.Type.HTTP)
                    .scheme("bearer")
                    .bearerFormat("JWT"));
            if (api.getPaths() == null) {
                return;
            }
            api.getPaths().forEach((path, item) -> {
                if (SecurityConfig.requiresAuthentication(path)) {
                    item.readOperations().forEach(operation ->
                            operation.addSecurityItem(new SecurityRequirement().addList(SCHEME)));
                }
            });
        };
    }
}
