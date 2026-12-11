package com.unaibermudez.tripmap.identity;

import static com.unaibermudez.tripmap.identity.RateLimitTest.assertRateLimited;
import static com.unaibermudez.tripmap.identity.RateLimitTest.email;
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
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** El límite de fallos de una IP contra un email, aparte del tope por email. */
@SpringBootTest(properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.login-ip.capacity=100", "tripmap.rate-limit.login-ip.period=1h",
        "tripmap.rate-limit.login-email.capacity=100", "tripmap.rate-limit.login-email.period=1h",
        "tripmap.rate-limit.login-email-ip.capacity=2", "tripmap.rate-limit.login-email-ip.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RateLimitLoginPairTest {

    @Autowired
    private MockMvcTester mvc;

    @Test
    void anIpFailingTwiceAgainstAnEmailIsBlockedForThatEmailOnly() {
        String ip = newIp();
        String email = email();
        assertThat(login(ip, email)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(ip, email)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertRateLimited(login(ip, email));
        // Otro email desde la misma IP, y el mismo email desde otra IP, siguen pudiendo intentarlo.
        assertThat(login(ip, email())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(newIp(), email)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    private MvcTestResult login(String ip, String email) {
        return mvc.post().uri("/api/v1/auth/login").with(from(ip)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"una contraseña larga\"}").exchange();
    }
}