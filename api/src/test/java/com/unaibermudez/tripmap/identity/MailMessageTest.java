package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import org.junit.jupiter.api.Test;

/** Los tres correos de la maqueta de 4.2: asunto, enlace en el HTML y en el texto, y frases clave. */
class MailMessageTest {

    private static final URI LINK = URI.create("https://tripmap.example/verificar-email?token=abc_DEF-123");

    @Test
    void verifyEmailHasTheMockupTexts() {
        MailMessage mail = MailMessage.verifyEmail(LINK);

        assertThat(mail.subject()).isEqualTo("Confirma tu correo en TripMap");
        assertThat(mail.html()).contains(LINK.toString(), "Confirmar mi correo", "caduca en 48 horas");
        assertThat(mail.text()).contains(LINK.toString(), "Caduca en 48 horas");
    }

    @Test
    void resetPasswordHasTheMockupTexts() {
        MailMessage mail = MailMessage.resetPassword(URI.create("https://tripmap.example/restablecer?token=abc"));

        assertThat(mail.subject()).isEqualTo("Cambia tu contraseña de TripMap");
        assertThat(mail.html()).contains("/restablecer?token=abc", "Elegir una contraseña nueva", "caduca en 1 hora");
        assertThat(mail.text()).contains("/restablecer?token=abc", "Caduca en 1 hora");
    }

    @Test
    void signInWithGoogleLinksToLoginWithoutAnyToken() {
        MailMessage mail = MailMessage.signInWithGoogle(URI.create("https://tripmap.example/login"));

        assertThat(mail.subject()).isEqualTo("Tu cuenta de TripMap entra con Google");
        assertThat(mail.html()).contains("https://tripmap.example/login", "Entrar con Google").doesNotContain("token");
        assertThat(mail.text()).contains("https://tripmap.example/login").doesNotContain("token");
    }

    @Test
    void toStringDoesNotLeakTheLinkOrTheBodies() {
        MailMessage mail = MailMessage.verifyEmail(LINK);

        assertThat(mail.toString()).contains("Confirma tu correo en TripMap").doesNotContain("abc_DEF-123", "html");
    }

    @Test
    void theHtmlEscapesTheLink() {
        MailMessage mail = MailMessage.verifyEmail(URI.create("https://tripmap.example/x?a=1&b=2"));

        assertThat(mail.html()).contains("a=1&amp;b=2").doesNotContain("a=1&b=2");
    }
}
