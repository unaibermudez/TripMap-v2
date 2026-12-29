package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.RegisterBody;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Con el registro cerrado (lo normal en {@code prod}). El caso abierto lo cubre {@link AuthApiTest}. */
@SpringBootTest(properties = "tripmap.registration.enabled=false")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RegistrationClosedTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void theProvidersEndpointSaysRegistrationIsClosed() {
        assertThat(mvc.get().uri("/api/v1/auth/providers")).hasStatus(HttpStatus.OK)
                .bodyJson().extractingPath("$.registration").isEqualTo(false);
    }

    @Test
    void registeringIsForbiddenAndCreatesNothing() throws Exception {
        String email = "u-" + UUID.randomUUID() + "@example.com";

        MvcTestResult result = mvc.post().uri("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, "una contraseña larga")).exchange();

        assertThat(result).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(JsonPath.<String>read(result.getResponse().getContentAsString(), "$.type"))
                .isEqualTo("urn:tripmap:problem:registration-closed");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM app_user WHERE email = ?", Integer.class, email))
                .isZero();
    }
}
