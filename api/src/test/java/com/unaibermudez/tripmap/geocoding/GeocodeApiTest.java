package com.unaibermudez.tripmap.geocoding;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;
import static org.assertj.core.api.Assertions.assertThat;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** {@code GET /api/v1/geocode} contra un Nominatim simulado con WireMock. */
@SpringBootTest(properties = {
        "tripmap.geocoding.min-interval=10ms",
        "tripmap.rate-limit.enabled=true",
        "tripmap.rate-limit.geocode.capacity=12", "tripmap.rate-limit.geocode.period=1h"})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class GeocodeApiTest {

    private static final WireMockServer NOMINATIM = new WireMockServer(options().dynamicPort());

    static {
        NOMINATIM.start();
    }

    @DynamicPropertySource
    static void nominatim(DynamicPropertyRegistry registry) {
        registry.add("tripmap.geocoding.base-url", () -> "http://localhost:" + NOMINATIM.port());
        registry.add("tripmap.geocoding.user-agent", () -> "TripMapTest/1 (+https://example.com)");
    }

    @AfterAll
    static void stop() {
        NOMINATIM.stop();
    }

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private String token;

    @BeforeEach
    void user() {
        NOMINATIM.resetAll();
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, "g-" + id + "@example.com");
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        token = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }

    private MvcTestResult geocode(String uri, Object... vars) {
        return mvc.get().uri(uri, vars).header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private static String place(String name, String displayName, String lat, String lon, String countryCode) {
        return "{\"lat\":\"" + lat + "\",\"lon\":\"" + lon + "\",\"name\":\"" + name + "\",\"display_name\":\""
                + displayName + "\",\"address\":{\"country_code\":\"" + countryCode + "\"}}";
    }

    @Test
    void mapsNominatimPlacesAndSendsTheConfiguredHeaders() throws Exception {
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("[" + place("Reikiavik",
                "Reikiavik, Capital Region, Islandia", "64.1466", "-21.9426", "is")
                + ",{\"lat\":\"1\",\"lon\":\"2\",\"name\":\"\",\"display_name\":\"Sin nombre, Mar\"}"
                + ",{\"lat\":\"x\",\"lon\":\"2\",\"name\":\"Roto\",\"display_name\":\"Roto\"}]")));

        MvcTestResult result = geocode("/api/v1/geocode?q={q}", "  Mapea  Reikiavik ");

        assertThat(result).hasStatus(HttpStatus.OK);
        String body = result.getResponse().getContentAsString();
        assertThat((List<?>) JsonPath.read(body, "$")).hasSize(2);
        assertThat((String) JsonPath.read(body, "$[0].name")).isEqualTo("Reikiavik");
        assertThat((String) JsonPath.read(body, "$[0].displayName")).isEqualTo("Reikiavik, Capital Region, Islandia");
        assertThat((String) JsonPath.read(body, "$[0].country")).isEqualTo("IS");
        assertThat(JsonPath.<List<Double>>read(body, "$[0].coords")).containsExactly(-21.9426, 64.1466);
        assertThat((String) JsonPath.read(body, "$[1].name")).isEqualTo("Sin nombre");
        assertThat((Object) JsonPath.read(body, "$[1].country")).isNull();

        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/search"))
                .withHeader("User-Agent", equalTo("TripMapTest/1 (+https://example.com)"))
                .withHeader("Accept-Language", equalTo("es"))
                .withQueryParam("format", equalTo("jsonv2"))
                .withQueryParam("addressdetails", equalTo("1"))
                .withQueryParam("limit", equalTo("10"))
                .withQueryParam("q", equalTo("mapea reikiavik")));
    }

    @Test
    void secondCallIsServedFromTheCacheAndTheQueryIsNormalized() throws Exception {
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("["
                + place("Vik", "Vik, Islandia", "63.4", "-19.0", "is") + "]")));

        assertThat(geocode("/api/v1/geocode?q={q}", "Cache  VIK")).hasStatus(HttpStatus.OK);
        MvcTestResult second = geocode("/api/v1/geocode?q={q}", " cache vik ");

        assertThat(second).hasStatus(HttpStatus.OK);
        assertThat((String) JsonPath.read(second.getResponse().getContentAsString(), "$[0].name")).isEqualTo("Vik");
        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/search")));
    }

    @Test
    void emptyResultsAreCachedToo() throws Exception {
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("[]")));

        for (int i = 0; i < 2; i++) {
            MvcTestResult result = geocode("/api/v1/geocode?q={q}", "lugar inexistente");
            assertThat(result).hasStatus(HttpStatus.OK);
            assertThat((List<?>) JsonPath.read(result.getResponse().getContentAsString(), "$")).isEmpty();
        }
        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/search")));
    }

    @Test
    void alwaysAsksForTheMaximumAndTrimsOnReturn() throws Exception {
        StringBuilder places = new StringBuilder("[");
        for (int i = 0; i < 6; i++) {
            places.append(i > 0 ? "," : "").append(place("P" + i, "P" + i + ", Mar", "1", "2", "is"));
        }
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson(places + "]")));

        MvcTestResult two = geocode("/api/v1/geocode?q={q}&limit=2", "con limite");
        MvcTestResult three = geocode("/api/v1/geocode?q={q}&limit=3", "con limite");
        MvcTestResult dflt = geocode("/api/v1/geocode?q={q}", "con limite");

        assertThat((List<?>) JsonPath.read(two.getResponse().getContentAsString(), "$")).hasSize(2);
        assertThat((List<?>) JsonPath.read(three.getResponse().getContentAsString(), "$")).hasSize(3);
        assertThat((List<?>) JsonPath.read(dflt.getResponse().getContentAsString(), "$")).hasSize(5);
        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/search")).withQueryParam("limit", equalTo("10")));
    }

    @Test
    void insertingPurgesEntriesOlderThanTheTtl() throws Exception {
        jdbc.update("INSERT INTO geocode_cache (query, results, created_at) VALUES ('vieja purga', '[]', now() - interval '91 days')");
        jdbc.update("INSERT INTO geocode_cache (query, results, created_at) VALUES ('reciente purga', '[]', now() - interval '89 days')");
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("[]")));

        assertThat(geocode("/api/v1/geocode?q={q}", "dispara purga")).hasStatus(HttpStatus.OK);

        assertThat(jdbc.queryForObject("SELECT count(*) FROM geocode_cache WHERE query = 'vieja purga'", Integer.class))
                .isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM geocode_cache WHERE query = 'reciente purga'",
                Integer.class)).isEqualTo(1);
    }

    @Test
    void expiredEntriesAreNotServedAndAreRefreshed() throws Exception {
        jdbc.update("INSERT INTO geocode_cache (query, results, created_at) VALUES ('caducada', '[]', now() - interval '100 days')");
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("[" + place("Vik", "Vik, Islandia",
                "63.4", "-19.0", "is") + "]")));

        MvcTestResult result = geocode("/api/v1/geocode?q=caducada");

        assertThat((List<?>) JsonPath.read(result.getResponse().getContentAsString(), "$")).hasSize(1);
        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/search")));
    }

    @Test
    void simultaneousIdenticalSearchesMakeASingleRequestToNominatim() throws Exception {
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("[" + place("Vik", "Vik, Islandia",
                "63.4", "-19.0", "is") + "]").withFixedDelay(800)));

        int callers = 4;
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(callers);
        try {
            java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
            List<java.util.concurrent.Future<MvcTestResult>> calls = new java.util.ArrayList<>();
            for (int i = 0; i < callers; i++) {
                calls.add(pool.submit(() -> {
                    start.await();
                    return geocode("/api/v1/geocode?q={q}", "simultanea");
                }));
            }
            start.countDown();
            for (java.util.concurrent.Future<MvcTestResult> call : calls) {
                MvcTestResult result = call.get(10, java.util.concurrent.TimeUnit.SECONDS);
                assertThat(result).hasStatus(HttpStatus.OK);
                assertThat((String) JsonPath.read(result.getResponse().getContentAsString(), "$[0].name"))
                        .isEqualTo("Vik");
            }
        } finally {
            pool.shutdownNow();
        }
        NOMINATIM.verify(1, getRequestedFor(urlPathEqualTo("/search")));
    }

    @Test
    void invalidParametersAreBadRequestsAndNeverReachNominatim() throws Exception {
        for (String uri : List.of("/api/v1/geocode", "/api/v1/geocode?q=",
                "/api/v1/geocode?q=" + "x".repeat(201), "/api/v1/geocode?q=ok&limit=0",
                "/api/v1/geocode?q=ok&limit=11")) {
            MvcTestResult result = geocode(uri);
            assertThat(result).as(uri).hasStatus(HttpStatus.BAD_REQUEST);
            assertThat(result.getResponse().getContentType()).as(uri).startsWith("application/problem+json");
        }
        assertThat(geocode("/api/v1/geocode?q=ok&limit=abc")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(geocode("/api/v1/geocode?q={q}", "  a ")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(geocode("/api/v1/geocode?q={q}", "   ")).hasStatus(HttpStatus.BAD_REQUEST);
        MvcTestResult result = geocode("/api/v1/geocode?q=a");
        assertThat((String) JsonPath.read(result.getResponse().getContentAsString(), "$.errors[0].pointer"))
                .isEqualTo("/q");
        NOMINATIM.verify(0, getRequestedFor(urlPathEqualTo("/search")));
    }

    @Test
    void nominatimFailuresAreServiceUnavailableAndNothingIsCached() throws Exception {
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(aResponse().withStatus(500).withBody("secreto")));

        MvcTestResult failed = geocode("/api/v1/geocode?q={q}", "caida 500");
        assertThat(failed).hasStatus(HttpStatus.SERVICE_UNAVAILABLE);
        String body = failed.getResponse().getContentAsString();
        assertThat((String) JsonPath.read(body, "$.type")).isEqualTo("urn:tripmap:problem:geocoding-unavailable");
        assertThat(body).doesNotContain("secreto");

        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(aResponse().withStatus(429).withBody("secreto")));
        assertThat(geocode("/api/v1/geocode?q={q}", "caida 429")).hasStatus(HttpStatus.SERVICE_UNAVAILABLE);

        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("no es json {")));
        assertThat(geocode("/api/v1/geocode?q={q}", "caida basura")).hasStatus(HttpStatus.SERVICE_UNAVAILABLE);

        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(aResponse().withStatus(500)));
        assertThat(geocode("/api/v1/geocode?q={q}", "caida 500")).hasStatus(HttpStatus.SERVICE_UNAVAILABLE);
        NOMINATIM.verify(2, getRequestedFor(urlPathEqualTo("/search")).withQueryParam("q", equalTo("caida 500")));
    }

    @Test
    void connectionRefusedIsServiceUnavailable() throws Exception {
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(aResponse()
                .withFault(com.github.tomakehurst.wiremock.http.Fault.CONNECTION_RESET_BY_PEER)));

        assertThat(geocode("/api/v1/geocode?q={q}", "reseteada")).hasStatus(HttpStatus.SERVICE_UNAVAILABLE);
    }

    @Test
    void searchesAreLimitedPerUser() throws Exception {
        NOMINATIM.stubFor(get(urlPathEqualTo("/search")).willReturn(okJson("[]")));

        for (int i = 0; i < 12; i++) {
            assertThat(geocode("/api/v1/geocode?q={q}", "limite " + i)).hasStatus(HttpStatus.OK);
        }
        MvcTestResult limited = geocode("/api/v1/geocode?q={q}", "limite 12");
        assertThat(limited).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(limited.getResponse().getHeader("Retry-After")).isNotNull();
    }
}
