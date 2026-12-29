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
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Límites de peticiones de las rutas de autenticación, con cubos pequeños para agotarlos. */
@SpringBootTest(properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.login-ip.capacity=3", "tripmap.rate-limit.login-ip.period=1h",
        "tripmap.rate-limit.login-email.capacity=2", "tripmap.rate-limit.login-email.period=1h",
        "tripmap.rate-limit.login-email-ip.capacity=100", "tripmap.rate-limit.login-email-ip.period=1h",
        "tripmap.rate-limit.refresh.capacity=2", "tripmap.rate-limit.refresh.period=1h",
        "tripmap.rate-limit.oauth.capacity=2", "tripmap.rate-limit.oauth.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RateLimitTest {

    private static final String PASSWORD = "una contraseña larga";

    @Autowired
    private MockMvcTester mvc;

    @Test
    void loginIsLimitedPerIpAndEachIpHasItsOwnBucket() {
        String ip = newIp();
        for (int i = 0; i < 3; i++) {
            assertThat(login(ip, email(), PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        }
        assertRateLimited(login(ip, email(), PASSWORD));
        // Otra IP no se ve afectada.
        assertThat(login(newIp(), email(), PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void failedLoginsAreLimitedPerEmailEvenFromDifferentIps() {
        String email = email();
        assertThat(login(newIp(), email, PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(newIp(), email, PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertRateLimited(login(newIp(), email, PASSWORD));
        // El email se normaliza: las mayúsculas no esquivan el límite.
        assertRateLimited(login(newIp(), email.toUpperCase(), PASSWORD));
        assertThat(login(newIp(), email(), PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void successfulLoginsDoNotUseUpTheEmailLimit() {
        String email = email();
        register(newIp(), email);
        // Con un tope de 2, cinco entradas correctas seguidas: solo los fallos cuentan.
        for (int i = 0; i < 5; i++) {
            assertThat(login(newIp(), email, PASSWORD)).hasStatus(HttpStatus.OK);
        }
        assertThat(login(newIp(), email, "otra contraseña larga")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(newIp(), email, PASSWORD)).hasStatus(HttpStatus.OK);
    }

    /** Con el límite de {@code application.yaml}: probar usuarios ocupados también lo gasta. */
    @Test
    void registerIsLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 10; i++) {
            assertThat(register(ip, email())).hasStatus(HttpStatus.ACCEPTED);
        }
        assertRateLimited(register(ip, email()));
        assertThat(register(newIp(), email())).hasStatus(HttpStatus.ACCEPTED);
    }

    @Test
    void refreshIsLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            assertThat(mvc.post().uri("/api/v1/auth/refresh").with(from(ip)).exchange())
                    .hasStatus(HttpStatus.FORBIDDEN);
        }
        assertRateLimited(mvc.post().uri("/api/v1/auth/refresh").with(from(ip)).exchange());
    }

    @Test
    void theGoogleRedirectIsLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 2; i++) {
            assertThat(mvc.get().uri("/oauth2/authorization/google").with(from(ip)).exchange()
                    .getResponse().getStatus()).isNotEqualTo(429);
        }
        assertRateLimited(mvc.get().uri("/oauth2/authorization/google").with(from(ip)).exchange());
    }

    /** La ruta se compara decodificada: {@code %6c} es una {@code l}. */
    @Test
    void anEncodedPathDoesNotEscapeTheLimit() {
        String ip = newIp();
        for (int i = 0; i < 3; i++) {
            assertThat(post("/api/v1/auth/%6cogin", ip, email(), PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        }
        assertRateLimited(post("/api/v1/auth/%6cogin", ip, email(), PASSWORD));
        // Y es el mismo cubo que la ruta sin codificar.
        assertRateLimited(login(ip, email(), PASSWORD));
    }

    @Test
    void dotSegmentsAndDoubleSlashesDoNotEscapeTheLimit() {
        String ip = newIp();
        for (int i = 0; i < 3; i++) {
            assertThat(login(ip, email(), PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        }
        assertRateLimited(post("/api/v1/auth/../auth/login", ip, email(), PASSWORD));
        assertRateLimited(post("/api/v1//auth/login", ip, email(), PASSWORD));
    }

    static void assertRateLimited(MvcTestResult result) {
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

    /** MockMvc no pasa por el contenedor: la IP del cliente se fija en la propia petición. */
    static org.springframework.test.web.servlet.request.RequestPostProcessor from(String ip) {
        return request -> {
            request.setRemoteAddr(ip);
            return request;
        };
    }

    private MvcTestResult login(String ip, String email, String password) {
        return post("/api/v1/auth/login", ip, email, password);
    }

    private MvcTestResult post(String path, String ip, String email, String password) {
        // URI y no plantilla: la plantilla volvería a codificar el % de la ruta.
        return mvc.post().uri(java.net.URI.create(path)).with(from(ip)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}").exchange();
    }

    private MvcTestResult register(String ip, String email) {
        return mvc.post().uri("/api/v1/auth/register").with(from(ip)).contentType(MediaType.APPLICATION_JSON)
                .content(RegisterBody.of(email, PASSWORD)).exchange();
    }

    static String email() {
        return "u-" + UUID.randomUUID() + "@example.com";
    }

    static String newIp() {
        return "10." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250) + "."
                + (int) (Math.random() * 250);
    }
}