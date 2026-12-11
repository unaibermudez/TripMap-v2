package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Límites de peticiones de las rutas de autenticación, con cubos pequeños para agotarlos. */
@SpringBootTest(properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.login-ip.capacity=3", "tripmap.rate-limit.login-ip.period=1h",
        "tripmap.rate-limit.login-email.capacity=2", "tripmap.rate-limit.login-email.period=1h",
        "tripmap.rate-limit.register.capacity=2", "tripmap.rate-limit.register.period=1h",
        "tripmap.rate-limit.refresh.capacity=2", "tripmap.rate-limit.refresh.period=1h",
        "tripmap.rate-limit.oauth.capacity=2", "tripmap.rate-limit.oauth.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RateLimitTest {

    @Autowired
    private MockMvcTester mvc;

    @Test
    void loginIsLimitedPerIpAndEachIpHasItsOwnBucket() {
        String ip = newIp();
        for (int i = 0; i < 3; i++) {
            assertThat(login(ip, email())).hasStatus(HttpStatus.UNAUTHORIZED);
        }
        assertRateLimited(login(ip, email()));
        // Otra IP no se ve afectada.
        assertThat(login(newIp(), email())).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void loginIsLimitedPerEmailEvenFromDifferentIps() {
        String email = email();
        assertThat(login(newIp(), email)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(newIp(), email)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertRateLimited(login(newIp(), email));
        // El email se normaliza: las mayúsculas no esquivan el límite.
        assertRateLimited(login(newIp(), email.toUpperCase()));
        assertThat(login(newIp(), email())).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void registerIsLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            assertThat(register(ip)).hasStatus(HttpStatus.ACCEPTED);
        }
        assertRateLimited(register(ip));
        assertThat(register(newIp())).hasStatus(HttpStatus.ACCEPTED);
    }

    @Test
    void refreshIsLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            assertThat(mvc.post().uri("/api/v1/auth/refresh").header("X-Forwarded-For", ip).exchange())
                    .hasStatus(HttpStatus.FORBIDDEN);
        }
        assertRateLimited(mvc.post().uri("/api/v1/auth/refresh").header("X-Forwarded-For", ip).exchange());
    }

    @Test
    void theGoogleRedirectIsLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            assertThat(mvc.get().uri("/oauth2/authorization/google").header("X-Forwarded-For", ip).exchange()
                    .getResponse().getStatus()).isNotEqualTo(429);
        }
        assertRateLimited(mvc.get().uri("/oauth2/authorization/google").header("X-Forwarded-For", ip).exchange());
    }

    private static void assertRateLimited(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(Long.parseLong(result.getResponse().getHeader("Retry-After"))).isBetween(1L, 3600L);
        try {
            assertThat(JsonPath.<String>read(result.getResponse().getContentAsString(), "$.type"))
                    .isEqualTo("urn:tripmap:problem:rate-limited");
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private MvcTestResult login(String ip, String email) {
        return mvc.post().uri("/api/v1/auth/login").header("X-Forwarded-For", ip)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"una contraseña larga\"}").exchange();
    }

    private MvcTestResult register(String ip) {
        return mvc.post().uri("/api/v1/auth/register").header("X-Forwarded-For", ip)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email() + "\",\"password\":\"una contraseña larga\"}").exchange();
    }

    private static String email() {
        return "u-" + UUID.randomUUID() + "@example.com";
    }

    private static String newIp() {
        return "10." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250) + "."
                + (int) (Math.random() * 250);
    }
}
