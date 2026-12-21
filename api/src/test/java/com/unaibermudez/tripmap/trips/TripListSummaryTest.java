package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import jakarta.persistence.EntityManagerFactory;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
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
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Lo que añade a la lista de «Mis viajes» la miniatura: portada, trazo, días y capítulos, sin N+1. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class TripListSummaryTest {

    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private TripRepository trips;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Test
    void eachTripCarriesItsCoverTraceDaysAndChapters() throws Exception {
        UUID userId = user();
        trip(userId, "Con fotos", true);
        trip(userId, "Sin fotos", false);
        // Vacío: sin paradas ni capítulos.
        trips.saveAndFlush(new Trip(userId, "vacio-" + UUID.randomUUID(), "Vacío", Trip.Kind.JOURNEY,
                Trip.Visibility.PRIVATE));

        DocumentContext body = JsonPath.parse(list(token(userId)).getResponse().getContentAsString());
        List<String> titles = body.read("$.items[*].title");
        int photos = titles.indexOf("Con fotos");
        assertThat(body.<Integer>read("$.items[" + photos + "].days")).isEqualTo(3);
        assertThat(body.<Integer>read("$.items[" + photos + "].chapters")).isEqualTo(2);
        assertThat(body.<Integer>read("$.items[" + photos + "].stopCount")).isEqualTo(3);
        // Como el catálogo: la apaisada de la parada con más fotos.
        assertThat(body.<String>read("$.items[" + photos + "].coverSrc")).isEqualTo("/ancha.jpg");
        assertThat(body.<Integer>read("$.items[" + photos + "].coverWidth")).isEqualTo(1600);
        assertThat(body.<List<List<Double>>>read("$.items[" + photos + "].trace"))
                .containsExactly(List.of(-22.0, 64.0), List.of(-20.0, 64.0), List.of(-18.0, 65.0));

        int plain = titles.indexOf("Sin fotos");
        assertThat(body.<Object>read("$.items[" + plain + "].coverSrc")).isNull();
        assertThat(body.<List<Object>>read("$.items[" + plain + "].trace")).hasSize(3);

        int empty = titles.indexOf("Vacío");
        assertThat(body.<Integer>read("$.items[" + empty + "].days")).isZero();
        assertThat(body.<Integer>read("$.items[" + empty + "].chapters")).isZero();
        assertThat(body.<Object>read("$.items[" + empty + "].coverSrc")).isNull();
        assertThat(body.<List<Object>>read("$.items[" + empty + "].trace")).isEmpty();
    }

    @Test
    void theNumberOfQueriesDoesNotGrowWithTheNumberOfTrips() throws Exception {
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.setStatisticsEnabled(true);

        UUID few = user();
        trip(few, "Uno", true);
        String fewToken = token(few);
        list(fewToken); // calienta cachés de la sesión (usuario, etc.)
        statistics.clear();
        list(fewToken);
        long withOne = statistics.getPrepareStatementCount();

        UUID many = user();
        for (int i = 0; i < 8; i++) {
            trip(many, "Viaje " + i, i % 2 == 0);
        }
        String manyToken = token(many);
        list(manyToken);
        statistics.clear();
        assertThat(JsonPath.<List<Object>>read(list(manyToken).getResponse().getContentAsString(), "$.items"))
                .hasSize(8);
        assertThat(statistics.getPrepareStatementCount()).isEqualTo(withOne);
    }

    private void trip(UUID ownerId, String title, boolean photos) {
        Trip trip = new Trip(ownerId, "t-" + UUID.randomUUID(), title, Trip.Kind.JOURNEY, Trip.Visibility.PRIVATE);
        Chapter first = trip.addChapter(0, "Uno", "#c2410c");
        Stop airport = first.addStop(UUID.randomUUID(), 0, "a", "A", "A", "IS",
                WGS84.createPoint(new Coordinate(-22, 64)), 1);
        Stop falls = first.addStop(UUID.randomUUID(), 1, "b", "B", "B", "IS",
                WGS84.createPoint(new Coordinate(-20, 64)), 2);
        Chapter second = trip.addChapter(1, "Dos", "#0f766e");
        Stop last = second.addStop(UUID.randomUUID(), 2, "c", "C", "C", "IS",
                WGS84.createPoint(new Coordinate(-18, 65)), 3);
        if (photos) {
            airport.setPhotos(List.of(photo("/a.jpg", 1600, 900)));
            falls.setPhotos(List.of(photo("/vertical.jpg", 900, 1600), photo("/ancha.jpg", 1600, 900)));
        }
        last.setDayEnd(3);
        trips.saveAndFlush(trip);
    }

    private static ItineraryDocument.PhotoDoc photo(String src, int width, int height) {
        return new ItineraryDocument.PhotoDoc(src, null, null, width, height, null);
    }

    private MvcTestResult list(String token) {
        return mvc.get().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private UUID user() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, ?)", id, "u-" + id + "@example.com", "USER");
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
