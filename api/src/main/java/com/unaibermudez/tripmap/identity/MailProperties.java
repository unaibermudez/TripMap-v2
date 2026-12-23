package com.unaibermudez.tripmap.identity;

import java.net.URI;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * El correo transaccional (slice 4.2). {@code webBaseUrl} es el origen público
 * de la web: los enlaces de los correos se construyen con él y nunca con el
 * {@code Host} de la petición, que elige quien la manda. {@code from} es la
 * dirección del remitente; vacía, el envío es simulado.
 */
@ConfigurationProperties("tripmap.mail")
record MailProperties(boolean requireVerifiedEmail, boolean logLinks, URI webBaseUrl, String from) {
}
