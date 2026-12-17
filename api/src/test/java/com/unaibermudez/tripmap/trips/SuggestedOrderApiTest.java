package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class SuggestedOrderApiTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private JsonMapper json;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    // Una línea de este a oeste con la tercera y la segunda parada cambiadas.
    private final List<UUID> ids = List.of(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
            UUID.randomUUID());
    private final double[] lngs = {0, 2, 1, 3};

    @Test
    void suggestsAShorterOrderWithoutTouchingTheTrip() throws Exception {
        String owner = token(user());
        String trip = createTrip(owner, "PRIVATE");
        assertThat(put(owner, trip)).hasStatus(HttpStatus.OK);
        String etag = mvc.get().uri("/api/v1/trips/{id}/itinerary", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).exchange().getResponse()
                .getHeader(HttpHeaders.ETAG);

        MvcTestResult result = suggested(owner, trip);

        assertThat(result).hasStatus(HttpStatus.OK);
        DocumentContext body = JsonPath.parse(result.getResponse().getContentAsString());
        assertThat(body.<List<String>>read("$.chapters[0].stopIds")).containsExactly(ids.get(0).toString(),
                ids.get(2).toString(), ids.get(1).toString(), ids.get(3).toString());
        assertThat(body.<Number>read("$.suggestedDistanceM").longValue())
                .isLessThan(body.<Number>read("$.currentDistanceM").longValue());
        // Unos 333 km entre 0 y 3 grados de longitud en el ecuador.
        assertThat(body.<Number>read("$.suggestedDistanceM").longValue()).isBetween(333_000L, 335_000L);
        assertThat(mvc.get().uri("/api/v1/trips/{id}/itinerary", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + owner).exchange().getResponse()
                .getHeader(HttpHeaders.ETAG)).isEqualTo(etag);
    }

    @Test
    void aStopNeverLeavesItsChapterEvenIfItFitsBetterInTheOther() throws Exception {
        String owner = token(user());
        String trip = createTrip(owner, "PRIVATE");
        List<UUID> first = List.of(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        List<UUID> second = List.of(UUID.randomUUID(), UUID.randomUUID());
        // La última parada del primer capítulo (lng 10) está junto al segundo (lng 10,5 y 12).
        assertThat(putChapters(owner, trip, List.of(chapter(first, new double[] {0, 10, 1}, "A"),
                chapter(second, new double[] {10.5, 12}, "B")))).hasStatus(HttpStatus.OK);

        DocumentContext body = JsonPath.parse(suggested(owner, trip).getResponse().getContentAsString());

        assertThat(body.<List<String>>read("$.chapters[0].stopIds")).containsExactly(first.get(0).toString(),
                first.get(2).toString(), first.get(1).toString());
        assertThat(body.<List<String>>read("$.chapters[1].stopIds")).containsExactly(second.get(0).toString(),
                second.get(1).toString());
        assertThat(body.<Number>read("$.suggestedDistanceM").longValue())
                .isLessThanOrEqualTo(body.<Number>read("$.currentDistanceM").longValue());
    }

    @Test
    void anEmptyTripHasAnEmptyOrder() throws Exception {
        String owner = token(user());
        String trip = createTrip(owner, "PRIVATE");

        DocumentContext body = JsonPath.parse(suggested(owner, trip).getResponse().getContentAsString());

        assertThat(body.<List<?>>read("$.chapters")).isEmpty();
        assertThat(body.<Number>read("$.suggestedDistanceM").longValue()).isZero();
    }

    @Test
    void whoCanReadCanAskAndWhoCannotGetsA404() throws Exception {
        String owner = token(user());
        String other = token(user());
        String hidden = createTrip(owner, "PRIVATE");
        String shown = createTrip(owner, "PUBLIC");

        assertThat(suggested(other, hidden)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(suggested(other, shown)).hasStatus(HttpStatus.OK);
        assertThat(suggested(other, UUID.randomUUID().toString())).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/api/v1/trips/{id}/suggested-order", hidden).exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
    }

    private MvcTestResult suggested(String token, String trip) {
        return mvc.get().uri("/api/v1/trips/{id}/suggested-order", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult put(String token, String trip) {
        return putChapters(token, trip, List.of(chapter(ids, lngs, "Todo")));
    }

    private Map<String, Object> chapter(List<UUID> chapterIds, double[] chapterLngs, String title) {
        List<Map<String, Object>> stops = new ArrayList<>();
        for (int i = 0; i < chapterIds.size(); i++) {
            Map<String, Object> stop = new LinkedHashMap<>();
            stop.put("id", chapterIds.get(i).toString());
            stop.put("slug", "p-" + chapterIds.get(i));
            stop.put("name", "p" + i);
            stop.put("title", "Parada " + i);
            stop.put("country", "IS");
            stop.put("coords", List.of(chapterLngs[i], 0.0));
            stop.put("dayStart", 1);
            stop.put("body", "");
            stop.put("arrivalMode", title.equals("B") || i > 0 ? "car" : null);
            stop.put("arrivalVia", List.of());
            stop.put("photos", List.of());
            stops.add(stop);
        }
        Map<String, Object> chapter = new LinkedHashMap<>();
        chapter.put("id", null);
        chapter.put("title", title);
        chapter.put("color", "#c2410c");
        chapter.put("stops", stops);
        return chapter;
    }

    private MvcTestResult putChapters(String token, String trip, List<Map<String, Object>> chapters) {
        return mvc.put().uri("/api/v1/trips/{id}/itinerary", trip)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).header(HttpHeaders.IF_MATCH, "\"0\"")
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("chapters", chapters))).exchange();
    }

    private String createTrip(String token, String visibility) throws Exception {
        MvcTestResult result = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"" + visibility + "\"}")
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        return JsonPath.parse(result.getResponse().getContentAsString()).read("$.id");
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", id, "u-" + id + "@example.com");
        return id;
    }

    private String token(UUID userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
