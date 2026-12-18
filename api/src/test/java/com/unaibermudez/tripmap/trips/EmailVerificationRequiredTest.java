package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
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
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * Con {@code tripmap.mail.require-verified-email} activo, publicar un viaje y
 * subir fotos piden el email verificado. Con el flag apagado (el resto de
 * tests y producción) lo prueba {@code AccountEmailApiTest}.
 */
@SpringBootTest(properties = "tripmap.mail.require-verified-email=true")
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class EmailVerificationRequiredTest {

    private static final MediaType MERGE_PATCH = MediaType.parseMediaType("application/merge-patch+json");

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private JwtEncoder encoder;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    @Test
    void anUnverifiedAccountCannotCreateAPublishedTrip() {
        String user = token(user(false));

        assertNotVerified(createTrip(user, "PUBLIC"));
        assertNotVerified(createTrip(user, "LINK"));
        assertThat(createTrip(user, "PRIVATE")).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void anUnverifiedAccountCannotPublishAPrivateTrip() throws Exception {
        String user = token(user(false));
        String id = id(createTrip(user, "PRIVATE"));

        assertNotVerified(patch(user, id, "{\"visibility\":\"PUBLIC\"}"));
        assertNotVerified(patch(user, id, "{\"visibility\":\"LINK\"}"));
        // Lo demás se edita igual.
        assertThat(patch(user, id, "{\"title\":\"Otro título\"}")).hasStatus(HttpStatus.OK);
    }

    @Test
    void anUnverifiedAccountCanStillMakeATripPrivateOrEditAPublishedOne() throws Exception {
        UUID owner = user(false);
        String user = token(owner);
        String id = id(createTrip(token(owner), "PRIVATE"));
        // Un viaje publicado antes de exigir la verificación.
        jdbc.update("UPDATE trip SET visibility = 'PUBLIC' WHERE id = ?::uuid", id);

        assertThat(patch(user, id, "{\"title\":\"Sigue público\",\"visibility\":\"PUBLIC\"}"))
                .hasStatus(HttpStatus.OK);
        assertThat(patch(user, id, "{\"visibility\":\"PRIVATE\"}")).hasStatus(HttpStatus.OK);
    }

    @Test
    void anUnverifiedAccountCannotUploadPhotos() throws Exception {
        String user = token(user(false));
        String id = id(createTrip(user, "PRIVATE"));

        assertNotVerified(upload(user, id));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM photo WHERE trip_id = ?::uuid", Integer.class, id))
                .isZero();
    }

    @Test
    void theAuthorizationErrorsComeBeforeTheVerification() throws Exception {
        String owner = token(user(true));
        String id = id(createTrip(owner, "PUBLIC"));
        String stranger = token(user(false));

        assertThat(upload(stranger, id)).hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.detail")
                .isEqualTo("No puedes editar este viaje");
        String hidden = id(createTrip(owner, "PRIVATE"));
        assertThat(upload(stranger, hidden)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void anUnverifiedAdministratorIsNotExempt() throws Exception {
        UUID admin = user(false, "ADMIN");
        String token = token(admin, "ADMIN");
        String id = id(createTrip(token, "PRIVATE"));

        assertNotVerified(createTrip(token, "PUBLIC"));
        assertNotVerified(patch(token, id, "{\"visibility\":\"LINK\"}"));
        assertNotVerified(upload(token, id));
    }

    @Test
    void aVerifiedAccountPublishesAndUploads() throws Exception {
        String user = token(user(true));

        assertThat(createTrip(user, "PUBLIC")).hasStatus(HttpStatus.CREATED);
        String id = id(createTrip(user, "PRIVATE"));
        assertThat(patch(user, id, "{\"visibility\":\"LINK\"}")).hasStatus(HttpStatus.OK);
        assertThat(upload(user, id)).hasStatus(HttpStatus.CREATED);
    }

    private static void assertNotVerified(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.type")
                .isEqualTo("urn:tripmap:problem:email-not-verified");
    }

    private MvcTestResult createTrip(String token, String visibility) {
        return mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Viaje\",\"kind\":\"JOURNEY\",\"visibility\":\"" + visibility + "\"}")
                .exchange();
    }

    private MvcTestResult patch(String token, String id, String body) throws Exception {
        MvcTestResult current = mvc.get().uri("/api/v1/trips/{id}", id)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
        return mvc.patch().uri("/api/v1/trips/{id}", id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header(HttpHeaders.IF_MATCH, current.getResponse().getHeader(HttpHeaders.ETAG))
                .contentType(MERGE_PATCH).content(body).exchange();
    }

    private MvcTestResult upload(String token, String id) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB), "jpg", out);
        return mvc.post().uri("/api/v1/trips/{id}/photos", id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .multipart().file(new MockMultipartFile("file", "f.jpg", "image/jpeg", out.toByteArray()))
                .exchange();
    }

    private static String id(MvcTestResult created) throws Exception {
        assertThat(created).hasStatus(HttpStatus.CREATED);
        return JsonPath.read(created.getResponse().getContentAsString(), "$.id");
    }

    private UUID user(boolean verified) {
        return user(verified, "USER");
    }

    private UUID user(boolean verified, String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role, email_verified_at) VALUES (?, ?, ?, "
                + (verified ? "now()" : "NULL") + ")", id, "v-" + id + "@example.com", role);
        return id;
    }

    private String token(UUID userId) {
        return token(userId, "USER");
    }

    private String token(UUID userId, String role) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(userId.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
    }
}
