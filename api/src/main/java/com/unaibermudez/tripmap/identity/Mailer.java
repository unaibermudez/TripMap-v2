package com.unaibermudez.tripmap.identity;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import java.io.UnsupportedEncodingException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * El envío de correo por SMTP. Sin proveedor configurado es simulado: solo
 * escribe en el log el destinatario y el asunto (nunca el cuerpo, que lleva el
 * enlace). El enlace, que lleva el token, solo se escribe con
 * {@code tripmap.mail.log-links}; con el perfil {@code prod} la API no arranca
 * si está activo, porque un token de restablecer la contraseña en el log de
 * producción deja entrar en la cuenta a quien lo lea.
 */
@Component
class Mailer {

    private static final Logger log = LoggerFactory.getLogger(Mailer.class);

    private static final String SENDER_NAME = "TripMap";

    private final JavaMailSender sender;
    private final String from;
    private final boolean simulated;
    private final boolean logLinks;

    Mailer(MailProperties properties, Environment environment, JavaMailSender sender) {
        if (properties.logLinks() && environment.matchesProfiles("prod")) {
            throw new IllegalStateException("tripmap.mail.log-links no puede estar activo en el perfil prod");
        }
        boolean hasHost = StringUtils.hasText(environment.getProperty("spring.mail.host"));
        if (hasHost != StringUtils.hasText(properties.from())) {
            throw new IllegalStateException("spring.mail.host y tripmap.mail.from van juntos: falta uno de los dos");
        }
        this.sender = sender;
        this.from = properties.from();
        this.simulated = !hasHost;
        this.logLinks = properties.logLinks();
    }

    /** Si el proveedor lo rechaza o no responde, lanza y la cola lo reintenta. */
    void send(String to, MailMessage message) {
        if (simulated) {
            log.info("Correo (simulado) a {}: «{}»", to, message.subject());
        } else {
            sender.send(mime(to, message));
            log.info("Correo enviado a {}: «{}»", to, message.subject());
        }
        if (logLinks) {
            log.info("Enlace del correo a {}: {}", to, message.link());
        }
    }

    private MimeMessage mime(String to, MailMessage message) {
        MimeMessage mime = sender.createMimeMessage();
        try {
            MimeMessageHelper helper = new MimeMessageHelper(mime, true, "UTF-8");
            helper.setFrom(from, SENDER_NAME);
            helper.setTo(to);
            helper.setSubject(message.subject());
            helper.setText(message.text(), message.html());
        } catch (MessagingException | UnsupportedEncodingException e) {
            throw new IllegalStateException("No se ha podido componer el correo", e);
        }
        return mime;
    }
}
