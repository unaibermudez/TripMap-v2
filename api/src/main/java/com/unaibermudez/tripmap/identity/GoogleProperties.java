package com.unaibermudez.tripmap.identity;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.util.StringUtils;

/**
 * El cliente OAuth de Google. Sin {@code client-id} el acceso con Google
 * queda desactivado y la API arranca igual. {@code issuer-uri} solo cambia en
 * los tests, para apuntar a un proveedor simulado.
 */
@ConfigurationProperties("tripmap.google")
record GoogleProperties(String clientId, String clientSecret,
        @DefaultValue("https://accounts.google.com") String issuerUri) {

    boolean enabled() {
        return StringUtils.hasText(clientId);
    }
}
