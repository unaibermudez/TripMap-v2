package com.unaibermudez.tripmap.identity;

import java.net.URI;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * El envío de correo, simulado mientras no haya proveedor: solo escribe en el
 * log el destinatario y el asunto. El enlace, que lleva el token, solo se
 * escribe con {@code tripmap.mail.log-links}; con el perfil {@code prod} la
 * API no arranca si está activo, porque un token de restablecer la contraseña
 * en el log de producción deja entrar en la cuenta a quien lo lea.
 */
@Component
class Mailer {

    private static final Logger log = LoggerFactory.getLogger(Mailer.class);

    private final boolean logLinks;

    Mailer(MailProperties properties, Environment environment) {
        if (properties.logLinks() && environment.matchesProfiles("prod")) {
            throw new IllegalStateException("tripmap.mail.log-links no puede estar activo en el perfil prod");
        }
        this.logLinks = properties.logLinks();
    }

    void send(String to, String subject, URI link) {
        log.info("Correo (simulado) a {}: «{}»", to, subject);
        if (logLinks) {
            log.info("Enlace del correo a {}: {}", to, link);
        }
    }
}
