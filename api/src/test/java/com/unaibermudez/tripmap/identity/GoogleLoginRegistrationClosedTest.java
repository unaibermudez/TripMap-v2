package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Con el registro cerrado, Google no da de alta a nadie, pero vincula y deja entrar a quien ya tiene cuenta. */
@SpringBootTest(properties = {
        "tripmap.registration.enabled=false",
        "tripmap.google.client-id=" + FakeGoogle.CLIENT_ID,
        "tripmap.google.client-secret=" + FakeGoogle.CLIENT_SECRET})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class GoogleLoginRegistrationClosedTest {

    @DynamicPropertySource
    static void google(DynamicPropertyRegistry registry) {
        registry.add("tripmap.google.issuer-uri", () -> FakeGoogle.instance().issuer());
    }

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void aNewGoogleAccountIsNotSignedUp() {
        String email = GoogleLoginTest.newEmail();

        MvcTestResult back = GoogleLoginTest.finish(mvc, GoogleLoginTest.start(mvc), GoogleLoginTest.newSubject(),
                email, true);

        GoogleLoginTest.assertError(back, "registration-closed");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM app_user WHERE email = ?", Integer.class, email))
                .isZero();
    }

    @Test
    void anExistingUserCanStillLinkAndEnter() {
        String email = GoogleLoginTest.newEmail();
        jdbc.update("INSERT INTO app_user (id, email, password_hash, role) VALUES (?, ?, 'x', 'USER')",
                UUID.randomUUID(), email);

        MvcTestResult back = GoogleLoginTest.finish(mvc, GoogleLoginTest.start(mvc), GoogleLoginTest.newSubject(),
                email, true);

        assertThat(back.getResponse().getRedirectedUrl()).endsWith(GoogleLoginHandler.CALLBACK);
    }
}
