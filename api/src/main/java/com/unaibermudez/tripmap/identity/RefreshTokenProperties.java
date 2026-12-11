package com.unaibermudez.tripmap.identity;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Vida del refresh. {@code ttl} es lo que dura cada token desde que se emite;
 * {@code familyTtl}, lo máximo que dura la sesión aunque se renueve; y
 * {@code reuseGrace}, el margen en el que presentar un token recién rotado se
 * toma como una carrera entre pestañas y no como un robo (ADR 0004).
 */
@ConfigurationProperties("tripmap.refresh-token")
record RefreshTokenProperties(Duration ttl, Duration familyTtl, Duration reuseGrace) {
}
