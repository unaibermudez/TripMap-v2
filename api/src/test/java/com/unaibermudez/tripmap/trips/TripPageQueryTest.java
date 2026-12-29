package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.io.IOException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/** Con servidor real: quien descodifica la query es Tomcat, y MockMvc no lo reproduce. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration.class)
class TripPageQueryTest {

    @LocalServerPort
    private int port;

    @Test
    void aBadlyEncodedQueryAnswersLikeTheTrip() throws IOException {
        String plain = get("/t/islandia-2026");
        assertThat(plain).startsWith("HTTP/1.1 200");

        for (String query : List.of("?stop=%zz", "?stop=%", "?utm=%zz&stop=x", "?%zz=1")) {
            String response = get("/t/islandia-2026" + query);
            assertThat(response).as(query).startsWith("HTTP/1.1 200");
            assertThat(body(response)).as(query).isEqualTo(body(plain));
        }
    }

    /** A mano: ningún cliente HTTP de Java deja mandar una URL mal codificada. */
    private String get(String path) throws IOException {
        try (Socket socket = new Socket("localhost", port)) {
            socket.getOutputStream().write(("GET " + path + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
                    .getBytes(StandardCharsets.US_ASCII));
            return new String(socket.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static String body(String response) {
        return response.substring(response.indexOf("\r\n\r\n"));
    }
}
