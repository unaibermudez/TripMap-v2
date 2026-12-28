package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/** Sin client-id (la configuración por defecto) la API arranca y el acceso con Google no existe. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class GoogleLoginDisabledTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private ApplicationContext context;

    @Test
    void thereIsNoGoogleClient() {
        assertThat(context.getBeanNamesForType(ClientRegistrationRepository.class)).isEmpty();
    }

    @Test
    void theAuthorizationEndpointIsNotFound() {
        assertThat(mvc.get().uri("/oauth2/authorization/google")).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/login/oauth2/code/google?code=x&state=y")).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void theProvidersEndpointSaysRegistrationIsOpen() {
        assertThat(mvc.get().uri("/api/v1/auth/providers")).bodyJson().extractingPath("$.registration").isEqualTo(true);
    }

    @Test
    void theProvidersEndpointSaysGoogleIsOff() {
        assertThat(mvc.get().uri("/api/v1/auth/providers")).hasStatus(HttpStatus.OK)
                .bodyJson().extractingPath("$.google").isEqualTo(false);
    }
}
