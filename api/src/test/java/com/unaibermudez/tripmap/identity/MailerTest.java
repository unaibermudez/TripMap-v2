package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import jakarta.mail.Multipart;
import jakarta.mail.Part;
import jakarta.mail.Session;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.io.IOException;
import java.net.URI;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.env.MockEnvironment;

/** El envío, simulado y por SMTP: qué sale, qué se escribe en el log y que en producción nunca se escribe el enlace. */
@ExtendWith(OutputCaptureExtension.class)
class MailerTest {

    private static final String TOKEN = "secreto-que-no-puede-salir-en-el-log-0123456";
    private final JavaMailSender sender = mock(JavaMailSender.class);
    private static final URI LINK = URI.create("https://tripmap.example/restablecer?token=" + TOKEN);

    @Test
    void withoutLogLinksOnlyTheRecipientAndSubjectAreLogged(CapturedOutput output) {
        mailer(false, new MockEnvironment()).send("ana@example.com", MailMessage.resetPassword(LINK));

        assertThat(output).contains("ana@example.com", "Cambia tu contraseña de TripMap").doesNotContain(TOKEN);
    }

    @Test
    void withLogLinksTheLinkIsLoggedToo(CapturedOutput output) {
        mailer(true, new MockEnvironment()).send("ana@example.com", MailMessage.resetPassword(LINK));

        assertThat(output).contains(LINK.toString());
    }

    @Test
    void refusesToStartInProdWithLogLinks() {
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");

        assertThatThrownBy(() -> mailer(true, prod)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("prod");
    }

    /** La configuración real del perfil prod, sobre la base, aplicada a un envío: el token no sale. */
    @Test
    void theProdProfileDoesNotLogTheLink(CapturedOutput output) throws IOException {
        StandardEnvironment environment = new StandardEnvironment();
        YamlPropertySourceLoader loader = new YamlPropertySourceLoader();
        List<PropertySource<?>> prod = loader.load("prod", new ClassPathResource("application-prod.yaml"));
        List<PropertySource<?>> base = loader.load("base", new ClassPathResource("application.yaml"));
        prod.forEach(environment.getPropertySources()::addLast);
        base.forEach(environment.getPropertySources()::addLast);
        environment.setActiveProfiles("prod");
        Binder binder = Binder.get(environment);

        assertThat(binder.bind("tripmap.mail.log-links", Boolean.class).get()).isFalse();
        assertThat(binder.bind("tripmap.mail.require-verified-email", Boolean.class).get()).isFalse();

        MailProperties properties = binder.bind("tripmap.mail", MailProperties.class).get();
        new Mailer(properties, environment, sender).send("ana@example.com", MailMessage.resetPassword(LINK));
        assertThat(output).contains("ana@example.com").doesNotContain(TOKEN);
    }

    @Test
    void withoutAProviderNothingIsSent() {
        mailer(false, new MockEnvironment()).send("ana@example.com", MailMessage.resetPassword(LINK));

        verifyNoInteractions(sender);
    }

    @Test
    void withAProviderItSendsBothBodiesFromTripMapAndLogsNoToken(CapturedOutput output) throws Exception {
        when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));

        smtpMailer().send("ana@example.com", MailMessage.resetPassword(LINK));

        ArgumentCaptor<MimeMessage> sent = ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(sent.capture());
        MimeMessage mime = sent.getValue();
        mime.saveChanges();
        InternetAddress from = (InternetAddress) mime.getFrom()[0];
        assertThat(from.getAddress()).isEqualTo("no-responder@tripmap.example");
        assertThat(from.getPersonal()).isEqualTo("TripMap");
        assertThat(mime.getAllRecipients()).containsExactly(new InternetAddress("ana@example.com"));
        assertThat(mime.getSubject()).isEqualTo("Cambia tu contraseña de TripMap");
        Bodies bodies = Bodies.of(mime);
        assertThat(bodies.text()).contains(LINK.toString(), "contraseña");
        assertThat(bodies.html()).contains("href=\"" + LINK + "\"", "contraseña");
        assertThat(output).contains("Correo enviado a ana@example.com").doesNotContain(TOKEN);
    }

    /** La cola reintenta lo que lanza: un fallo del proveedor no se puede tragar aquí. */
    @Test
    void aProviderFailureReachesTheQueueWithoutTheToken() {
        when(sender.createMimeMessage()).thenReturn(new MimeMessage((Session) null));
        doThrow(new MailSendException("sin conexión")).when(sender).send(any(MimeMessage.class));

        assertThatThrownBy(() -> smtpMailer().send("ana@example.com", MailMessage.resetPassword(LINK)))
                .isInstanceOf(MailSendException.class).hasMessageNotContaining(TOKEN);
    }

    @Test
    void refusesToStartWithTheProviderHalfConfigured() {
        MockEnvironment onlyHost = new MockEnvironment().withProperty("spring.mail.host", "smtp.example");

        assertThatThrownBy(() -> mailer(false, onlyHost)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("tripmap.mail.from");
        assertThatThrownBy(() -> new Mailer(properties(false, "no-responder@tripmap.example"), new MockEnvironment(),
                sender)).isInstanceOf(IllegalStateException.class).hasMessageContaining("spring.mail.host");
    }

    private Mailer smtpMailer() {
        return new Mailer(properties(false, "no-responder@tripmap.example"),
                new MockEnvironment().withProperty("spring.mail.host", "smtp.example"), sender);
    }

    private Mailer mailer(boolean logLinks, MockEnvironment environment) {
        return new Mailer(properties(logLinks, ""), environment, sender);
    }

    private static MailProperties properties(boolean logLinks, String from) {
        return new MailProperties(false, logLinks, URI.create("https://tripmap.example"), from);
    }

    /** Los dos cuerpos del multipart, texto y HTML. */
    private record Bodies(String text, String html) {

        static Bodies of(Part part) throws Exception {
            if (part.getContent() instanceof Multipart multipart) {
                String text = null;
                String html = null;
                for (int i = 0; i < multipart.getCount(); i++) {
                    Bodies child = of(multipart.getBodyPart(i));
                    text = child.text() != null ? child.text() : text;
                    html = child.html() != null ? child.html() : html;
                }
                return new Bodies(text, html);
            }
            String content = (String) part.getContent();
            return part.isMimeType("text/html") ? new Bodies(null, content)
                    : new Bodies(content, null);
        }
    }
}
