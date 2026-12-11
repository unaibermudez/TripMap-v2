package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Cuota de viajes por cuenta, con un límite de 2 para agotarla. */
@SpringBootTest(properties = "tripmap.quota.max-trips=2")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class TripQuotaTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Test
    void creatingUpToTheLimitWorksAndTheNextOneFails() throws Exception {
        UUID user = user("USER");
        String token = token(user, "USER");

        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
        MvcTestResult refused = create(token);

        assertThat(refused).hasStatus(HttpStatus.CONFLICT);
        assertThat(refused.getResponse().getContentType()).isEqualTo("application/problem+json");
        String body = refused.getResponse().getContentAsString();
        assertThat(JsonPath.<String>read(body, "$.type")).isEqualTo("urn:tripmap:problem:quota-exceeded");
        assertThat(JsonPath.<String>read(body, "$.resource")).isEqualTo("trips");
        assertThat(JsonPath.<Integer>read(body, "$.limit")).isEqualTo(2);
        assertThat(used(user)).isEqualTo(2);
        // El rechazado no ha dejado el viaje a medias.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE owner_id = ?", Integer.class, user))
                .isEqualTo(2);
    }

    @Test
    void deletingATripFreesTheQuota() throws Exception {
        UUID user = user("USER");
        String token = token(user, "USER");
        String first = JsonPath.read(create(token).getResponse().getContentAsString(), "$.id");
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
        assertThat(create(token)).hasStatus(HttpStatus.CONFLICT);

        assertThat(mvc.delete().uri("/api/v1/trips/" + first).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(used(user)).isEqualTo(1);
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void anAdminDeletingSomeoneElsesTripFreesTheOwnersQuota() throws Exception {
        UUID owner = user("USER");
        String ownerToken = token(owner, "USER");
        String id = JsonPath.read(create(ownerToken).getResponse().getContentAsString(), "$.id");

        assertThat(mvc.delete().uri("/api/v1/trips/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token(user("ADMIN"), "ADMIN")))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(used(owner)).isZero();
    }

    @Test
    void anAdminHasNoLimit() throws Exception {
        String token = token(user("ADMIN"), "ADMIN");
        for (int i = 0; i < 4; i++) {
            assertThat(create(token)).hasStatus(HttpStatus.CREATED);
        }
    }

    @Test
    void twoConcurrentCreationsAtTheLimitLetOnlyOneThrough() throws Exception {
        UUID user = user("USER");
        String token = token(user, "USER");
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);

        int threads = 6;
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                String title = "Concurrente " + UUID.randomUUID();
                Callable<Integer> call = () -> {
                    start.await();
                    return create(token, title).getResponse().getStatus();
                };
                results.add(pool.submit(call));
            }
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : results) {
                statuses.add(result.get());
            }
            assertThat(statuses.stream().filter(s -> s == 201)).hasSize(1);
            assertThat(statuses.stream().filter(s -> s == 409)).hasSize(threads - 1);
        } finally {
            pool.shutdownNow();
        }
        assertThat(used(user)).isEqualTo(2);
    }

    private long used(UUID user) {
        return jdbc.queryForObject("SELECT trips_used FROM user_quota WHERE user_id = ?", Long.class, user);
    }

    private UUID user(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, "u-" + id + "@example.com", role);
        return id;
    }

    private String token(UUID userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }

    private MvcTestResult create(String token) {
        return create(token, "Viaje");
    }

    private MvcTestResult create(String token, String title) {
        return mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"kind\":\"JOURNEY\",\"visibility\":\"PRIVATE\"}").exchange();
    }
}
