package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.URI;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;

/** El envío simulado: qué escribe en el log y que en producción nunca escribe el enlace. */
@ExtendWith(OutputCaptureExtension.class)
class MailerTest {

    private static final String TOKEN = "secreto-que-no-puede-salir-en-el-log-0123456";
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
        new Mailer(properties, environment).send("ana@example.com", MailMessage.resetPassword(LINK));
        assertThat(output).contains("ana@example.com").doesNotContain(TOKEN);
    }

    private static Mailer mailer(boolean logLinks, MockEnvironment environment) {
        return new Mailer(new MailProperties(false, logLinks, URI.create("https://tripmap.example")), environment);
    }
}
