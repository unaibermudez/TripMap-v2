package com.unaibermudez.tripmap.trips;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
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

/** Cuentas y viajes para los tests de la parte pública (lista, perfil y destacados). */
final class PublicFixtures {

    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    /** {@code username} nulo: aún no lo ha elegido. */
    record Account(UUID id, String email, String username, String bearer) {
    }

    /** Una parada: país, longitud, latitud, días y fotos apaisadas. */
    record At(String country, double lng, double lat, int dayStart, Integer dayEnd, List<String> photos) {

        static At of(String country, int day) {
            return new At(country, -3, 43, day, null, List.of());
        }
    }

    private final MockMvcTester mvc;
    private final JdbcTemplate jdbc;
    private final JwtEncoder encoder;
    private final String issuer;
    private final TripRepository trips;

    PublicFixtures(MockMvcTester mvc, JdbcTemplate jdbc, JwtEncoder encoder, String issuer,
            TripRepository trips) {
        this.mvc = mvc;
        this.jdbc = jdbc;
        this.encoder = encoder;
        this.issuer = issuer;
        this.trips = trips;
    }

    /** Verificada, con username y el nombre «Ana Pública». */
    Account account() {
        Account account = accountWithoutUsername();
        String username = "u-" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
        rename(account, username, "Ana Pública");
        return new Account(account.id(), account.email(), username, account.bearer());
    }

    Account accountWithoutUsername() {
        UUID id = UUID.randomUUID();
        String email = id + "@example.com";
        jdbc.update("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (?, ?, 'USER', now())", id, email);
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        String token = encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), claims)).getTokenValue();
        return new Account(id, email, null, "Bearer " + token);
    }

    void rename(Account account, String username, String displayName) {
        var result = mvc.put().uri("/api/v1/me/profile").header(HttpHeaders.AUTHORIZATION, account.bearer())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + username + "\",\"displayName\":\"" + displayName + "\"}").exchange();
        org.assertj.core.api.Assertions.assertThat(result).hasStatus(HttpStatus.OK);
    }

    Trip trip(Account owner, Trip.Kind kind, Trip.Visibility visibility, LocalDate startDate, At... stops) {
        String tag = UUID.randomUUID().toString();
        Trip trip = new Trip(owner.id(), "t-" + tag, "Viaje " + tag, kind, visibility);
        trip.setStartDate(startDate);
        if (stops.length > 0) {
            Chapter chapter = trip.addChapter(0, "Capítulo", "#c2410c");
            for (int i = 0; i < stops.length; i++) {
                At at = stops[i];
                Stop stop = chapter.addStop(UUID.randomUUID(), i, "parada-" + i, "Parada " + i, "Parada " + i,
                        at.country(), WGS84.createPoint(new Coordinate(at.lng(), at.lat())), at.dayStart());
                stop.setDayEnd(at.dayEnd());
                stop.setPhotos(at.photos().stream()
                        .map(src -> new ItineraryDocument.PhotoDoc(src, null, null, 1600, 900, null)).toList());
            }
        }
        return trips.saveAndFlush(trip);
    }
}
