package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/**
 * Con un servidor real, el contenedor resuelve la IP del cliente desde
 * {@code X-Forwarded-For} (server.forward-headers-strategy: framework) y el límite la usa.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.login-ip.capacity=1", "tripmap.rate-limit.login-ip.period=1h"})
@Import(TestcontainersConfiguration.class)
class RateLimitForwardedForTest {

    @LocalServerPort
    private int port;

    @Test
    void clientsBehindTheProxyHaveTheirOwnBucket() throws Exception {
        assertThat(login("203.0.113.1")).isEqualTo(401);
        assertThat(login("203.0.113.1")).isEqualTo(429);
        assertThat(login("203.0.113.2")).isEqualTo(401);
    }

    /**
     * El cliente es la primera entrada de la cadena: por eso Caddy tiene que sobrescribir
     * {@code X-Forwarded-For} y no añadir a lo que traiga el navegador (deploy/README.md).
     */
    @Test
    void theClientIsTheFirstEntryOfTheForwardedChain() throws Exception {
        assertThat(login("198.51.100.1, 203.0.113.50")).isEqualTo(401);
        assertThat(login("198.51.100.1, 203.0.113.99")).isEqualTo(429);
        assertThat(login("198.51.100.2, 203.0.113.50")).isEqualTo(401);
    }
    private int login(String forwardedFor) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login"))
                .header("Content-Type", "application/json").header("X-Forwarded-For", forwardedFor)
                .POST(HttpRequest.BodyPublishers.ofString(
                        "{\"email\":\"" + java.util.UUID.randomUUID() + "@example.com\",\"password\":\"x\"}"))
                .build();
        return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
    }
}
