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
    void deletingATripForeverFreesTheQuotaAndTheTrashDoesNot() throws Exception {
        UUID user = user("USER");
        String token = token(user, "USER");
        String first = JsonPath.read(create(token).getResponse().getContentAsString(), "$.id");
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
        assertThat(create(token)).hasStatus(HttpStatus.CONFLICT);

        assertThat(mvc.delete().uri("/api/v1/trips/" + first).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(used(user)).isEqualTo(2);
        assertThat(create(token)).hasStatus(HttpStatus.CONFLICT);
        assertThat(mvc.delete().uri("/api/v1/trips/trash/" + first)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(used(user)).isEqualTo(1);
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void aTripDeletedByAnAdminFreesTheOwnersQuotaWhenTheOwnerEmptiesIt() throws Exception {
        UUID owner = user("USER");
        String ownerToken = token(owner, "USER");
        String id = JsonPath.read(create(ownerToken).getResponse().getContentAsString(), "$.id");

        assertThat(mvc.delete().uri("/api/v1/trips/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token(user("ADMIN"), "ADMIN")))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(used(owner)).isEqualTo(1);
        assertThat(mvc.delete().uri("/api/v1/trips/trash/" + id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(used(owner)).isZero();
    }

    @Test
    void aRefusedCreationLeavesNoTripAndConsumesNothing() throws Exception {
        UUID user = user("USER");
        String token = token(user, "USER");
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
        // Un alta que no pasa la validación no reserva nada.
        assertThat(mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"  \",\"visibility\":\"PRIVATE\"}")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(used(user)).isEqualTo(1);
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);

        String title = "Rechazado " + UUID.randomUUID();
        assertThat(create(token, title)).hasStatus(HttpStatus.CONFLICT);
        assertThat(create(token, title)).hasStatus(HttpStatus.CONFLICT);

        // Ni el viaje ni la reserva: lo que ve el usuario y lo contado siguen en 2.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE slug LIKE ?", Integer.class,
                TripService.slugify(title) + "%")).isZero();
        String list = mvc.get().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange()
                .getResponse().getContentAsString();
        assertThat(JsonPath.<Integer>read(list, "$.totalItems")).isEqualTo(2);
        assertThat(used(user)).isEqualTo(2);
    }

    @Test
    void oneUsersQuotaDoesNotAffectAnother() throws Exception {
        UUID full = user("USER");
        String fullToken = token(full, "USER");
        assertThat(create(fullToken)).hasStatus(HttpStatus.CREATED);
        assertThat(create(fullToken)).hasStatus(HttpStatus.CREATED);
        assertThat(create(fullToken)).hasStatus(HttpStatus.CONFLICT);

        UUID fresh = user("USER");
        String freshToken = token(fresh, "USER");
        assertThat(create(freshToken)).hasStatus(HttpStatus.CREATED);
        assertThat(create(freshToken)).hasStatus(HttpStatus.CREATED);

        assertThat(used(full)).isEqualTo(2);
        assertThat(used(fresh)).isEqualTo(2);
        assertThat(create(fullToken)).hasStatus(HttpStatus.CONFLICT);
    }

    /** La cuota cuenta viajes: con ella agotada, los que ya tienes se siguen editando. */
    @Test
    void atTheLimitExistingTripsCanStillBeEdited() throws Exception {
        UUID user = user("USER");
        String token = token(user, "USER");
        String id = JsonPath.read(create(token).getResponse().getContentAsString(), "$.id");
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);

        assertThat(mvc.patch().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header(HttpHeaders.IF_MATCH, "\"0\"").contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Cambiado\"}")).hasStatus(HttpStatus.OK);
        String itinerary = """
                {"chapters":[{"id":null,"title":"Costa","color":"#c2410c","stops":[
                  {"id":"%s","slug":"reikiavik","name":"Reikiavik","title":"Reikiavik","country":"IS",
                   "coords":[-21.94,64.14],"dayStart":1,"body":"","arrivalMode":null,"arrivalVia":[],"photos":[]}
                ]}]}""".formatted(UUID.randomUUID());
        assertThat(mvc.put().uri("/api/v1/trips/" + id + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).header(HttpHeaders.IF_MATCH, "\"1\"")
                .contentType(MediaType.APPLICATION_JSON).content(itinerary)).hasStatus(HttpStatus.OK);

        assertThat(used(user)).isEqualTo(2);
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

    /** Varios borrados definitivos a la vez del mismo viaje: la cuota se libera una sola vez. */
    @Test
    void twoConcurrentDeletesOfTheSameTripFreeTheQuotaOnce() throws Exception {
        UUID user = user("USER");
        String token = token(user, "USER");
        String id = JsonPath.read(create(token).getResponse().getContentAsString(), "$.id");
        assertThat(create(token)).hasStatus(HttpStatus.CREATED);
        assertThat(used(user)).isEqualTo(2);
        assertThat(mvc.delete().uri("/api/v1/trips/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .hasStatus(HttpStatus.NO_CONTENT);

        int threads = 6;
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                Callable<Integer> call = () -> {
                    start.await();
                    return mvc.delete().uri("/api/v1/trips/trash/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .exchange().getResponse().getStatus();
                };
                results.add(pool.submit(call));
            }
            start.countDown();
            for (Future<Integer> result : results) {
                assertThat(result.get()).isIn(204, 404);
            }
        } finally {
            pool.shutdownNow();
        }
        // Quedaba un viaje: la cuota usada es 1, no 0 ni un valor recortado por liberar de más.
        assertThat(used(user)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM trip WHERE owner_id = ?", Integer.class, user))
                .isEqualTo(1);
    }

    /** Tres altas simultáneas con el mismo título acaban todas con slug propio, sin 500. */
    @Test
    void concurrentCreationsWithTheSameTitleGetDistinctSlugs() throws Exception {
        String token = token(user("ADMIN"), "ADMIN");
        String title = "Mismo título " + UUID.randomUUID();

        int threads = 3;
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<String> slugs = new ArrayList<>();
        try {
            List<Future<MvcTestResult>> results = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                Callable<MvcTestResult> call = () -> {
                    start.await();
                    return create(token, title);
                };
                results.add(pool.submit(call));
            }
            start.countDown();
            for (Future<MvcTestResult> result : results) {
                MvcTestResult created = result.get();
                assertThat(created).hasStatus(HttpStatus.CREATED);
                slugs.add(JsonPath.read(created.getResponse().getContentAsString(), "$.slug"));
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(slugs).doesNotHaveDuplicates().hasSize(threads);
    }

    @Test
    void theNextSlugIsTheHighestSuffixPlusOne() throws Exception {
        String token = token(user("ADMIN"), "ADMIN");
        String title = "Sufijo " + UUID.randomUUID();
        String base = TripService.slugify(title);
        for (int i = 0; i < 3; i++) {
            assertThat(create(token, title)).hasStatus(HttpStatus.CREATED);
        }
        jdbc.update("DELETE FROM trip WHERE slug = ?", base + "-2");

        String slug = JsonPath.read(create(token, title).getResponse().getContentAsString(), "$.slug");

        assertThat(slug).isEqualTo(base + "-4");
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
                .content("{\"title\":\"" + title + "\",\"visibility\":\"PRIVATE\"}").exchange();
    }
}
