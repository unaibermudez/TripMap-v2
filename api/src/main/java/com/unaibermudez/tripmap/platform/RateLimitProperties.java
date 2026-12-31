package com.unaibermudez.tripmap.platform;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Límites de peticiones (rutas de autenticación, geocodificación y lectura pública). Cada regla es una
 * capacidad que se recupera de forma continua a lo largo del periodo.
 */
@ConfigurationProperties("tripmap.rate-limit")
public record RateLimitProperties(boolean enabled, Rule loginIp, Rule loginEmail, Rule loginEmailIp, Rule register, Rule refresh,
        Rule passwordResetIp, Rule passwordResetEmail, Rule emailToken, Rule verificationResend, Rule oauth, Rule geocode, Rule publicRead, Rule media,
        Rule mcpOauth, Rule mcpAuthorize, Rule mcpUnauthenticated, Rule mcpConnection, Rule mcpAccount,
        Rule mcpAccountDay, Rule mcpWrites, Rule mcpPublishDay, Rule mcpGeocodeDay) {

    public record Rule(int capacity, Duration period) {
    }
}
