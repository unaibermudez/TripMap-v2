package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.doReturn;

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
import org.springframework.web.ErrorResponseException;

/** Un upsert que no escribe alguna fila (el WHERE la deja fuera) no puede acabar en un itinerario a medias. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class ItineraryWriteConflictTest {

    @MockitoSpyBean
    private JdbcTemplate jdbc;

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Test
    void aStopThatIsNotWrittenAnswers409AndRollsBackTheWholeSave() throws Exception {
        UUID userId = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", userId, "u-" + userId + "@example.com");
        String token = token(userId);
        String tripId = JsonPath.read(mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"PRIVATE\"}").exchange()
                .getResponse().getContentAsString(), "$.id");
        doReturn(new int[] {0}).when(jdbc).batchUpdate(contains("INSERT INTO stop"), anyList(), any(int[].class));

        MvcTestResult result = mvc.put().uri("/api/v1/trips/" + tripId + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).header(HttpHeaders.IF_MATCH, "\"0\"")
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"chapters":[{"id":null,"title":"Costa","color":"#c2410c","stops":[
                          {"id":"%s","slug":"reikiavik","name":"Reikiavik","title":"Reikiavik","country":"IS",
                           "coords":[-21.94,64.14],"dayStart":1,"body":"","arrivalMode":null,"arrivalVia":[],"photos":[]}
                        ]}]}""".formatted(UUID.randomUUID())).exchange();

        assertThat(result).hasStatus(HttpStatus.CONFLICT);
        assertThat(result.getResponse().getContentType()).isEqualTo("application/problem+json");
        assertThat(JsonPath.<String>read(result.getResponse().getContentAsString(), "$.type"))
                .isEqualTo("urn:tripmap:problem:itinerary-write-conflict");
        // Nada a medias: ni capítulo, ni parada, ni versión nueva.
        assertThat(jdbc.queryForObject("SELECT count(*) FROM chapter WHERE trip_id = ?", Integer.class,
                UUID.fromString(tripId))).isZero();
        assertThat(jdbc.queryForObject("SELECT version FROM trip WHERE id = ?", Long.class, UUID.fromString(tripId)))
                .isZero();
    }

    @Test
    void requireWrittenAcceptsFullCountsAndTheDriversNoInfoMarker() {
        assertThatCode(() -> ItineraryService.requireWritten(new int[] {1, 1}, 2, "parada")).doesNotThrowAnyException();
        assertThatCode(() -> ItineraryService.requireWritten(new int[] {-2, -2}, 2, "parada")).doesNotThrowAnyException();
    }

    @Test
    void requireWrittenRejectsAZeroOrAMissingCount() {
        assertThatThrownBy(() -> ItineraryService.requireWritten(new int[] {1, 0}, 2, "parada"))
                .isInstanceOfSatisfying(ErrorResponseException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
        assertThatThrownBy(() -> ItineraryService.requireWritten(new int[] {1}, 2, "capítulo"))
                .isInstanceOf(ErrorResponseException.class);
    }

    private String token(UUID userId) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}