package com.unaibermudez.tripmap.identity;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configuración del token de acceso. Las claves van en PEM (PKCS#8 la
 * privada, X.509 la pública); vacías, se genera un par al arrancar.
 */
@ConfigurationProperties("tripmap.jwt")
record JwtProperties(String issuer, Duration accessTokenTtl, String privateKey, String publicKey) {
}
