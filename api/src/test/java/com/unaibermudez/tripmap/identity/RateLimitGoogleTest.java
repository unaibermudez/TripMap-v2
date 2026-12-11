package com.unaibermudez.tripmap.identity;

import static com.unaibermudez.tripmap.identity.RateLimitTest.assertRateLimited;
import static com.unaibermudez.tripmap.identity.RateLimitTest.from;
import static com.unaibermudez.tripmap.identity.RateLimitTest.newIp;
import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/** Con Google activado, su cadena de seguridad no esquiva el límite por IP de las rutas del baile. */
@SpringBootTest(properties = {
        "tripmap.google.client-id=" + FakeGoogle.CLIENT_ID,
        "tripmap.google.client-secret=" + FakeGoogle.CLIENT_SECRET,
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.oauth.capacity=2", "tripmap.rate-limit.oauth.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RateLimitGoogleTest {

    @DynamicPropertySource
    static void google(DynamicPropertyRegistry registry) {
        registry.add("tripmap.google.issuer-uri", () -> FakeGoogle.instance().issuer());
    }

    @Autowired
    private MockMvcTester mvc;

    @Test
    void theAuthorizationRedirectIsLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            assertThat(mvc.get().uri("/oauth2/authorization/google").with(from(ip)).exchange())
                    .hasStatus(HttpStatus.FOUND);
        }
        assertRateLimited(mvc.get().uri("/oauth2/authorization/google").with(from(ip)).exchange());
        assertThat(mvc.get().uri("/oauth2/authorization/google").with(from(newIp())).exchange())
                .hasStatus(HttpStatus.FOUND);
    }

    @Test
    void theCallbackIsLimitedPerIpToo() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            assertThat(mvc.get().uri("/login/oauth2/code/google").param("code", "x").param("state", "y")
                    .with(from(ip)).exchange()).hasStatus(HttpStatus.FOUND);
        }
        assertRateLimited(mvc.get().uri("/login/oauth2/code/google").param("code", "x").param("state", "y")
                .with(from(ip)).exchange());
    }

    @Test
    void anEncodedAuthorizationPathIsLimitedToo() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            mvc.get().uri(java.net.URI.create("/oauth2/authorization/%67oogle")).with(from(ip)).exchange();
        }
        assertRateLimited(mvc.get().uri("/oauth2/authorization/google").with(from(ip)).exchange());
    }
}