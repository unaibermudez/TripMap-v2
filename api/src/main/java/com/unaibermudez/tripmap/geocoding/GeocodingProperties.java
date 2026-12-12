package com.unaibermudez.tripmap.geocoding;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Configuración del proxy de Nominatim (ver {@code application.yaml}). */
@ConfigurationProperties("tripmap.geocoding")
public record GeocodingProperties(String baseUrl, String userAgent, Duration timeout, Duration minInterval,
        Duration maxWait, Duration cacheTtl) {
}
