package com.unaibermudez.tripmap.identity;

import java.net.URI;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Component;
import org.springframework.web.ErrorResponseException;

/**
 * Si un usuario tiene que verificar su email antes de hacer algo (publicar un
 * viaje, subir fotos). Se lee de la base y no del token, que puede tener hasta
 * 15 minutos. Con {@code tripmap.mail.require-verified-email} apagado no exige nada.
 */
@Component
public class EmailVerification {

    private final AppUserRepository users;
    private final MailProperties properties;

    EmailVerification(AppUserRepository users, MailProperties properties) {
        this.users = users;
        this.properties = properties;
    }

    /** Lanza {@link EmailNotVerifiedException} (403) si hace falta el email verificado y no lo está. */
    public void require(UUID userId) {
        if (!properties.requireVerifiedEmail()) {
            return;
        }
        boolean verified = users.findById(userId).map(user -> user.getEmailVerifiedAt() != null).orElse(false);
        if (!verified) {
            throw new EmailNotVerifiedException();
        }
    }

    public static class EmailNotVerifiedException extends ErrorResponseException {

        public static final URI TYPE = URI.create("urn:tripmap:problem:email-not-verified");

        EmailNotVerifiedException() {
            super(HttpStatus.FORBIDDEN, problem(), null);
        }

        private static ProblemDetail problem() {
            ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN,
                    "Confirma tu correo con el enlace que te hemos enviado para publicar viajes y subir fotos.");
            problem.setType(TYPE);
            problem.setTitle("Correo sin verificar");
            return problem;
        }
    }
}
