package com.unaibermudez.tripmap.identity;

import static com.unaibermudez.tripmap.identity.RateLimitTest.assertRateLimited;
import static com.unaibermudez.tripmap.identity.RateLimitTest.from;
import static com.unaibermudez.tripmap.identity.RateLimitTest.newIp;
import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@SpringBootTest(properties = {
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.mcp-oauth.capacity=2", "tripmap.rate-limit.mcp-oauth.period=1h",
        "tripmap.rate-limit.mcp-authorize.capacity=2", "tripmap.rate-limit.mcp-authorize.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class RateLimitMcpTest {

    @Autowired
    private MockMvcTester mvc;

    @ParameterizedTest
    @ValueSource(strings = {"/oauth/token", "/oauth/revoke"})
    void tokenRoutesAreLimitedPerIp(String path) {
        String ip = newIp();
        assertThat(post(path, ip)).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(post(path, ip)).hasStatus(HttpStatus.BAD_REQUEST);
        assertRateLimited(post(path, ip));
        assertThat(post(path, newIp())).hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void startingAConnectionIsLimitedPerIp() {
        String ip = newIp();
        assertThat(mvc.get().uri("/oauth/authorize").with(from(ip))).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(mvc.get().uri("/oauth/authorize").with(from(ip))).hasStatus(HttpStatus.BAD_REQUEST);
        assertRateLimited(mvc.get().uri("/oauth/authorize").with(from(ip)).exchange());
    }

    private MvcTestResult post(String path, String ip) {
        return mvc.post().uri(path).with(from(ip)).contentType(MediaType.APPLICATION_FORM_URLENCODED).exchange();
    }
}
