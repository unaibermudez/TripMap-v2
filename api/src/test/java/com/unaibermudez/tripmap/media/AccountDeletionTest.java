package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.imageio.ImageIO;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Exportar y borrar la cuenta: lo que se lleva, lo que se queda y lo que hay que repetir para borrar. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class AccountDeletionTest {

    private static final String PASSWORD = "una-contraseña-larga-1";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Autowired
    private PasswordEncoder passwords;

    @MockitoSpyBean
    private PhotoStorage storage;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private record Account(UUID id, String email, String token) {
    }

    private Account account(boolean withPassword) {
        UUID id = UUID.randomUUID();
        String email = "u-" + id + "@example.com";
        jdbc.update("INSERT INTO app_user (id, email, role, password_hash) VALUES (?, ?, 'USER', ?)", id, email,
                withPassword ? passwords.encode(PASSWORD) : null);
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of("USER")).build();
        String token = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
        return new Account(id, email, token);
    }

    private String createTrip(Account who, String title) throws Exception {
        MvcTestResult created = mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"kind\":\"JOURNEY\",\"visibility\":\"PRIVATE\"}").exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        return JsonPath.read(created.getResponse().getContentAsString(), "$.id");
    }

    private UUID photo(Account who, String tripId) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, gps_lat, gps_lng)
                VALUES (?, ?::uuid, ?, 10, 10, 100, 43.26, -2.93)""", id, tripId, who.id());
        for (String variant : List.of("large", "thumb", "w800", "w1200")) {
            storage.put(PhotoService.key(id, variant), new byte[] { 1 });
        }
        return id;
    }

    private MvcTestResult delete(Account who, String body) {
        return mvc.delete().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token())
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private String confirm(Account who, String password) {
        return "{\"email\":\"" + who.email() + "\"" + (password == null ? "" : ",\"password\":\"" + password + "\"") + "}";
    }

    private int count(String table, String column, Object value) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table + " WHERE " + column + " = ?", Integer.class, value);
    }

    @Test
    void exportHasTheAccountTheTripsAndThePhotosAsADownloadWithoutTheHash() throws Exception {
        Account me = account(true);
        Account other = account(true);
        String trip = createTrip(me, "Mi viaje");
        createTrip(other, "De otra persona");
        UUID photo = photo(me, trip);

        MvcTestResult result = mvc.get().uri("/api/v1/me/export").header(HttpHeaders.AUTHORIZATION, "Bearer " + me.token())
                .exchange();

        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION)).startsWith("attachment");
        String body = result.getResponse().getContentAsString();
        assertThat(JsonPath.<String>read(body, "$.account.email")).isEqualTo(me.email());
        assertThat(JsonPath.<Boolean>read(body, "$.account.hasPassword")).isTrue();
        assertThat(JsonPath.<List<?>>read(body, "$.trips")).hasSize(1);
        assertThat(JsonPath.<String>read(body, "$.trips[0].trip.title")).isEqualTo("Mi viaje");
        assertThat(JsonPath.<List<?>>read(body, "$.trips[0].itinerary.chapters")).isNotNull();
        assertThat(JsonPath.<String>read(body, "$.photos[0].id")).isEqualTo(photo.toString());
        assertThat(JsonPath.<Double>read(body, "$.photos[0].gpsLat")).isEqualTo(43.26);
        assertThat(body).doesNotContain("password_hash", "passwordHash", other.email(), "De otra persona");
    }

    @Test
    void deletingNeedsTheEmailAndThePasswordAndFailingChangesNothing() throws Exception {
        Account me = account(true);
        createTrip(me, "Sigue aquí");

        assertThat(delete(me, "{\"email\":\"otra@example.com\",\"password\":\"" + PASSWORD + "\"}"))
                .hasStatus(HttpStatus.FORBIDDEN);
        assertThat(delete(me, confirm(me, "no-es-esta"))).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(delete(me, confirm(me, null))).hasStatus(HttpStatus.FORBIDDEN);

        assertThat(count("app_user", "id", me.id())).isEqualTo(1);
        assertThat(count("trip", "owner_id", me.id())).isEqualTo(1);
    }

    @Test
    void deletingRemovesEverythingOfTheAccountAndNothingOfTheRest() throws Exception {
        Account me = account(true);
        Account other = account(true);
        String trip = createTrip(me, "Se va");
        String othersTrip = createTrip(other, "Se queda");
        UUID mine = photo(me, trip);
        UUID theirs = photo(other, othersTrip);
        jdbc.update("INSERT INTO share_link (id, trip_id, token_hash, expires_at) VALUES (?, ?::uuid, ?, NULL)",
                UUID.randomUUID(), trip, "h-" + UUID.randomUUID());

        MvcTestResult result = delete(me, confirm(me, PASSWORD));

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(result.getResponse().getHeader(HttpHeaders.SET_COOKIE)).contains("Max-Age=0");
        assertThat(count("app_user", "id", me.id())).isZero();
        assertThat(count("trip", "owner_id", me.id())).isZero();
        assertThat(count("share_link", "trip_id", UUID.fromString(trip))).isZero();
        assertThat(count("user_quota", "user_id", me.id())).isZero();
        assertThat(count("photo", "id", mine)).isZero();
        for (String variant : List.of("large", "thumb", "w800", "w1200")) {
            assertThat(storage.exists(PhotoService.key(mine, variant))).as(variant).isFalse();
            assertThat(storage.exists(PhotoService.key(theirs, variant))).as(variant).isTrue();
        }
        // Lo de otra persona sigue intacto.
        assertThat(count("trip", "owner_id", other.id())).isEqualTo(1);
        assertThat(count("photo", "id", theirs)).isEqualTo(1);
        assertThat(storage.get(PhotoService.key(theirs, "large"))).isNotEmpty();
        // El token aún no ha caducado, pero la cuenta ya no existe.
        assertThat(delete(me, confirm(me, PASSWORD))).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    /** De la subida real al borrado: se generan las cuatro, la cuota cuenta dos y no queda ninguna. */
    @Test
    void anUploadedPhotoHasItsVariantsOutsideTheQuotaAndTheyGoWithTheAccount() throws Exception {
        Account me = account(true);
        jdbc.update("UPDATE app_user SET email_verified_at = now() WHERE id = ?", me.id());
        String trip = createTrip(me, "Con foto");
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2400, 1600, BufferedImage.TYPE_INT_RGB), "jpg", jpeg);

        MvcTestResult uploaded = mvc.post().uri("/api/v1/trips/{id}/photos", trip).multipart()
                .file(new MockMultipartFile("file", "a.jpg", "image/jpeg", jpeg.toByteArray()))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + me.token()).exchange();

        assertThat(uploaded).hasStatus(HttpStatus.CREATED);
        UUID id = UUID.fromString(JsonPath.read(uploaded.getResponse().getContentAsString(), "$.id"));
        assertThat(ImageIO.read(new ByteArrayInputStream(storage.get(PhotoService.key(id, "w800")))).getWidth())
                .isEqualTo(800);
        assertThat(jdbc.queryForObject("SELECT bytes FROM photo WHERE id = ?", Long.class, id)).isEqualTo(
                (long) storage.get(PhotoService.key(id, "large")).length
                        + storage.get(PhotoService.key(id, "thumb")).length);

        assertThat(delete(me, confirm(me, PASSWORD))).hasStatus(HttpStatus.NO_CONTENT);

        for (String variant : List.of("large", "thumb", "w800", "w1200")) {
            assertThat(storage.exists(PhotoService.key(id, variant))).as(variant).isFalse();
        }
    }

    @Test
    void aFailedUploadLeavesNoFilesAndNoRow() throws Exception {
        Account me = account(true);
        jdbc.update("UPDATE app_user SET email_verified_at = now() WHERE id = ?", me.id());
        String trip = createTrip(me, "Falla");
        ByteArrayOutputStream jpeg = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2400, 1600, BufferedImage.TYPE_INT_RGB), "jpg", jpeg);
        List<String> written = new ArrayList<>();
        // Falla el último de los cuatro ficheros.
        doAnswer(call -> {
            if (written.size() == 3) {
                throw new IllegalStateException("S3 no responde");
            }
            written.add(call.getArgument(0));
            return call.callRealMethod();
        }).when(storage).put(anyString(), any());

        MvcTestResult uploaded = mvc.post().uri("/api/v1/trips/{id}/photos", trip).multipart()
                .file(new MockMultipartFile("file", "a.jpg", "image/jpeg", jpeg.toByteArray()))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + me.token()).exchange();

        assertThat(uploaded).failure().hasRootCauseMessage("S3 no responde");
        assertThat(written).hasSize(3).allSatisfy(key -> assertThat(storage.exists(key)).as(key).isFalse());
        assertThat(count("photo", "owner_id", me.id())).isZero();
    }

    @Test
    void anAccountWithoutPasswordDeletesWithJustTheEmail() throws Exception {
        Account google = account(false);

        assertThat(delete(google, confirm(google, null))).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(count("app_user", "id", google.id())).isZero();
    }
}
