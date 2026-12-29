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
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/** La lectura pública sin sesión tiene su propio límite por IP. */
@SpringBootTest(properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.public-read.capacity=3", "tripmap.rate-limit.public-read.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RateLimitPublicReadTest {

    @Autowired
    private MockMvcTester mvc;

    @Test
    void publicReadsAreLimitedPerIp() {
        String ip = newIp();
        for (int i = 0; i < 3; i++) {
            assertThat(mvc.get().uri("/api/v1/public/trips/no-existe").with(from(ip)).exchange())
                    .hasStatus(HttpStatus.NOT_FOUND);
        }
        assertRateLimited(mvc.get().uri("/api/v1/public/trips/no-existe").with(from(ip)).exchange());
        // La página del viaje comparte el cubo, y otra IP tiene el suyo.
        assertRateLimited(mvc.get().uri("/t/no-existe").with(from(ip)).exchange());
        assertRateLimited(mvc.get().uri("/api/v1/public/trips").with(from(ip)).exchange());
        assertRateLimited(mvc.get().uri("/api/v1/public/users/tripmap").with(from(ip)).exchange());
        assertThat(mvc.get().uri("/api/v1/public/trips/no-existe").with(from(newIp())).exchange())
                .hasStatus(HttpStatus.NOT_FOUND);
    }
}
