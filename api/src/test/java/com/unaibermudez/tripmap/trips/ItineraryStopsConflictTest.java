package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.util.List;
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
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Un guardado que confirma entre el If-Match y el de aceptar una propuesta: 412, como un ETag viejo. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class ItineraryStopsConflictTest {

    @MockitoSpyBean
    private ItineraryService itinerary;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Test
    void aSaveThatCommitsInBetweenAnswers412AndChangesNothing() throws Exception {
        UUID userId = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", userId, "u-" + userId + "@example.com");
        String token = token(userId);
        UUID trip = UUID.fromString(JsonPath.read(mvc.post().uri("/api/v1/trips")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"PRIVATE\"}").exchange()
                .getResponse().getContentAsString(), "$.id"));
        UUID photo = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO photo (id, trip_id, owner_id, width, height, bytes) VALUES (?, ?, ?, 10, 10, 100)""",
                photo, trip, userId);
        UUID batch = UUID.randomUUID();
        jdbc.update("INSERT INTO stop_proposal_batch (id, trip_id, status) VALUES (?, ?, 'READY')", batch, trip);
        UUID proposal = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO stop_proposal (id, batch_id, position, lat, lng, name, country, photo_ids)
                VALUES (?, ?, 0, 64.1, -21.9, 'Lugar', 'IS', ARRAY[?::uuid])""", proposal, batch, photo.toString());
        // Justo antes de guardar, otra conexión sube la versión y confirma (como un PUT del editor).
        doAnswer(invocation -> {
            Thread other = new Thread(() -> jdbc.update("UPDATE trip SET version = version + 1 WHERE id = ?", trip));
            other.start();
            other.join();
            return invocation.callRealMethod();
        }).when(itinerary).replace(any(UUID.class), anyString(), any(ItineraryDocument.class));

        MvcTestResult result = mvc.post().uri("/api/v1/trips/{id}/stop-proposals/{p}/accept", trip, proposal)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).header(HttpHeaders.IF_MATCH, "\"0\"")
                .exchange();

        assertThat(result).hasStatus(HttpStatus.PRECONDITION_FAILED);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(jdbc.queryForObject("SELECT status FROM stop_proposal WHERE id = ?", String.class, proposal))
                .isEqualTo("PENDING");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE trip_id = ?", Integer.class, trip)).isZero();
    }

    private String token(UUID userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
