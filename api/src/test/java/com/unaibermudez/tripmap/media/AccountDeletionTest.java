package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.platform.QuotaService;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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
import org.springframework.test.util.AopTestUtils;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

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

    @MockitoSpyBean
    private QuotaService quota;

    @Autowired
    private PlatformTransactionManager transactions;

    @Value("${tripmap.jwt.issuer}")
    private String issuer;

    private record Account(UUID id, String email, String token) {
    }

    private Account account(boolean withPassword) {
        return account(withPassword, "USER");
    }

    private Account account(boolean withPassword, String role) {
        UUID id = UUID.randomUUID();
        String email = "u-" + id + "@example.com";
        jdbc.update("INSERT INTO app_user (id, email, role, password_hash) VALUES (?, ?, ?, ?)", id, email, role,
                withPassword ? passwords.encode(PASSWORD) : null);
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder().issuer(issuer).subject(id.toString()).issuedAt(now)
                .expiresAt(now.plusSeconds(600)).claim("roles", List.of(role)).build();
        String token = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(SignatureAlgorithm.RS256).build(), claims))
                .getTokenValue();
        return new Account(id, email, token);
    }

    private MvcTestResult postTrip(Account who, String title) {
        return mvc.post().uri("/api/v1/trips").header(HttpHeaders.AUTHORIZATION, "Bearer " + who.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"" + title + "\",\"visibility\":\"PRIVATE\"}").exchange();
    }

    /** Hasta que {@code work} acabe o alguna conexión esté esperando un bloqueo de Postgres. */
    private void untilDoneOrBlocked(Future<?> work) {
        Awaitility.await().until(() -> work.isDone() || jdbc.queryForObject(
                "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'", Integer.class) > 0);
    }

    private String createTrip(Account who, String title) throws Exception {
        MvcTestResult created = postTrip(who, title);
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

    private void trash(Account who, String tripId) {
        assertThat(mvc.delete().uri("/api/v1/trips/" + tripId).header(HttpHeaders.AUTHORIZATION,
                "Bearer " + who.token())).hasStatus(HttpStatus.NO_CONTENT);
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
        String trashed = createTrip(me, "En la papelera");
        trash(me, trashed);
        jdbc.update("""
                INSERT INTO itinerary_backup (trip_id, title, itinerary, saved_at)
                VALUES (?::uuid, 'Antes del asistente', '{"chapters": []}', now())""", trashed);

        MvcTestResult result = mvc.get().uri("/api/v1/me/export").header(HttpHeaders.AUTHORIZATION, "Bearer " + me.token())
                .exchange();

        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(result.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION)).startsWith("attachment");
        String body = result.getResponse().getContentAsString();
        assertThat(JsonPath.<String>read(body, "$.account.email")).isEqualTo(me.email());
        assertThat(JsonPath.<Boolean>read(body, "$.account.hasPassword")).isTrue();
        assertThat(JsonPath.<List<?>>read(body, "$.trips")).hasSize(2);
        assertThat(JsonPath.<Object>read(body, "$.trips[0].deletedAt")).isNull();
        assertThat(JsonPath.<String>read(body, "$.trips[1].trip.title")).isEqualTo("En la papelera");
        assertThat(JsonPath.<String>read(body, "$.trips[1].deletedAt")).isNotBlank();
        assertThat(JsonPath.<Object>read(body, "$.trips[0].backup")).isNull();
        assertThat(JsonPath.<String>read(body, "$.trips[1].backup.title")).isEqualTo("Antes del asistente");
        assertThat(JsonPath.<List<?>>read(body, "$.trips[1].backup.itinerary.chapters")).isEmpty();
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
        String trashed = createTrip(me, "En la papelera");
        UUID trashedPhoto = photo(me, trashed);
        trash(me, trashed);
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
        assertThat(count("photo", "id", trashedPhoto)).isZero();
        assertThat(storage.exists(PhotoService.key(trashedPhoto, "large"))).isFalse();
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

    /** Borrar la cuenta manda sobre quien use sus fotos: no esperan a que el otro viaje deje de usarlas. */
    @Test
    void deletingTheAccountTakesItsPhotosEvenIfAnotherTripUsesThem() throws Exception {
        Account me = account(true);
        Account other = account(true);
        UUID mine = photo(me, createTrip(me, "Se va"));
        String othersTrip = createTrip(other, "Se queda");
        UUID chapter = UUID.randomUUID();
        jdbc.update("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (?, ?::uuid, 0, 'c', '#112233')",
                chapter, othersTrip);
        jdbc.update("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start,
                    photos)
                VALUES (?, ?::uuid, ?, 0, 's', 'n', 't', 'ES', 'POINT(1 1)', 1, ?::jsonb)""", UUID.randomUUID(),
                othersTrip, chapter, "[{\"src\":\"/media/" + mine + "/large\",\"width\":10,\"height\":10}]");

        assertThat(delete(me, confirm(me, PASSWORD))).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(count("photo", "id", mine)).isZero();
        for (String variant : List.of("large", "thumb", "w800", "w1200")) {
            assertThat(storage.exists(PhotoService.key(mine, variant))).as(variant).isFalse();
        }
        assertThat(count("stop", "trip_id", UUID.fromString(othersTrip))).isEqualTo(1);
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

    /** El borrado llega con el alta a medias: la cuota ya reservada y el viaje sin insertar. */
    @Test
    void creatingATripWhileTheAccountIsDeletedDoesNotDeadlock() throws Exception {
        Account me = account(true);
        // Con la fila de cuota ya creada, reservar no comprueba su FK y no toca la cuenta por sí solo.
        createTrip(me, "El primero");
        CountDownLatch reserved = new CountDownLatch(1);
        CountDownLatch resume = new CountDownLatch(1);
        // Se programa sobre el espía: a través del proxy, la propagación MANDATORY rechaza la llamada.
        QuotaService spy = AopTestUtils.getUltimateTargetObject(quota);
        doAnswer(call -> {
            call.callRealMethod();
            reserved.countDown();
            assertThat(resume.await(30, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(spy).reserve(eq(me.id()), any(), anyLong());

        CompletableFuture<MvcTestResult> creation = CompletableFuture.supplyAsync(() -> postTrip(me, "A la vez"));
        assertThat(reserved.await(30, TimeUnit.SECONDS)).isTrue();
        CompletableFuture<MvcTestResult> deletion = CompletableFuture
                .supplyAsync(() -> delete(me, confirm(me, PASSWORD)));
        untilDoneOrBlocked(deletion);
        resume.countDown();

        assertThat(creation.get(30, TimeUnit.SECONDS)).hasStatus(HttpStatus.CREATED);
        assertThat(deletion.get(30, TimeUnit.SECONDS)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(count("app_user", "id", me.id())).isZero();
        assertThat(count("trip", "owner_id", me.id())).isZero();
        assertThat(count("user_quota", "user_id", me.id())).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = { "USER", "ADMIN" })
    void creatingATripWhenTheDeletionWinsAnswersThatTheAccountIsGone(String role) throws Exception {
        Account me = account(true, role);

        CompletableFuture<MvcTestResult> creation = new TransactionTemplate(transactions).execute(status -> {
            jdbc.update("DELETE FROM app_user WHERE id = ?", me.id());
            CompletableFuture<MvcTestResult> late = CompletableFuture.supplyAsync(() -> postTrip(me, "Tarde"));
            untilDoneOrBlocked(late);
            return late;
        });

        MvcTestResult result = creation.get(30, TimeUnit.SECONDS);
        assertThat(result).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(result.getResponse().getContentAsString()).contains("La cuenta ya no existe");
        assertThat(count("trip", "owner_id", me.id())).isZero();
        assertThat(count("user_quota", "user_id", me.id())).isZero();
    }
}
