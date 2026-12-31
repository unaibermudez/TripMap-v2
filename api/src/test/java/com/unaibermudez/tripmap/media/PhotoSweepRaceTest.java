package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.doAnswer;

import com.jayway.jsonpath.JsonPath;
import com.unaibermudez.tripmap.TestcontainersConfiguration;
import com.unaibermudez.tripmap.trips.LockWaits;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.support.TransactionTemplate;

/** Volver a colocar una foto mientras el barrido la borra: nunca un 200 con la foto rota, gane quien gane. */
@SpringBootTest(properties = { "tripmap.photos.sweep=true", "tripmap.rate-limit.enabled=false" })
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class PhotoSweepRaceTest {

    private static final String PASSWORD = "una-contraseña-larga-1";

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TransactionTemplate tx;

    @Autowired
    private PasswordEncoder passwords;

    @Autowired
    private PhotoSweeper sweeper;

    @MockitoSpyBean
    private PhotoStorage storage;

    private final UUID trip = UUID.randomUUID();
    private final UUID stop = UUID.randomUUID();
    private final UUID photo = UUID.randomUUID();
    private String token;

    /** Un viaje con una parada sin fotos, y una foto de hace tres días que ya no está en ella. */
    @BeforeEach
    void aPhotoTheSweepWouldDelete() {
        UUID owner = UUID.randomUUID();
        String email = "u-" + owner + "@example.com";
        jdbc.update("""
                INSERT INTO app_user (id, email, role, password_hash, email_verified_at)
                VALUES (?, ?, 'USER', ?, now())""", owner, email, passwords.encode(PASSWORD));
        token = JsonPath.read(body(mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}").exchange()),
                "$.accessToken");
        UUID chapter = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO trip (id, owner_id, slug, title, kind, visibility)
                VALUES (?, ?, ?, 'Viaje', 'JOURNEY', 'PRIVATE')""", trip, owner, "t-" + trip);
        jdbc.update("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (?, ?, 0, 'c', '#112233')",
                chapter, trip);
        jdbc.update("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start)
                VALUES (?, ?, ?, 0, 's', 'n', 't', 'ES', 'POINT(1 1)', 1)""", stop, trip, chapter);
        jdbc.update("""
                INSERT INTO photo (id, trip_id, owner_id, width, height, bytes, created_at)
                VALUES (?, ?, ?, 10, 10, 100, now() - interval '3 days')""", photo, trip, owner);
        for (String variant : List.of("large", "thumb", "w800", "w1200")) {
            storage.put(PhotoService.key(photo, variant), new byte[] { 1 });
        }
    }

    @Test
    void theSweepKeepsAPhotoThatASaveIsPuttingBack() throws Exception {
        CompletableFuture<MvcTestResult> save = new CompletableFuture<>();
        CompletableFuture<Integer> sweep = new CompletableFuture<>();
        tx.executeWithoutResult(status -> {
            // El guardado se para al escribir la parada, con la foto ya comprobada y sin confirmar.
            jdbc.queryForList("SELECT id FROM stop WHERE id = ? FOR UPDATE", stop);
            save.completeAsync(this::putPhotoBack);
            LockWaits.untilDoneOrWaiting(jdbc, save, 1);
            sweep.completeAsync(sweeper::sweep);
            LockWaits.untilDoneOrWaiting(jdbc, sweep, 2);
        });

        assertThat(save.get(30, TimeUnit.SECONDS)).hasStatus(HttpStatus.OK);
        sweep.get(30, TimeUnit.SECONDS);
        assertThat(rows()).isOne();
        assertThat(storage.exists(PhotoService.key(photo, "large"))).isTrue();
    }

    @Test
    void aSaveDoesNotPutBackAPhotoThatTheSweepIsDeleting() throws Exception {
        AtomicReference<CompletableFuture<MvcTestResult>> save = new AtomicReference<>();
        doAnswer(call -> {
            if (save.get() == null) {
                save.set(CompletableFuture.supplyAsync(this::putPhotoBack));
                // Dentro de la transacción del barrido: su conexión es la que hace esperar al guardado.
                LockWaits.untilDoneOrWaiting(jdbc, save.get(), 1);
            }
            return call.callRealMethod();
        }).when(storage).delete(contains(photo.toString()));

        sweeper.sweep();

        MvcTestResult result = save.get().get(30, TimeUnit.SECONDS);
        assertThat(result).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT);
        assertThat(body(result)).contains("photo-not-found", "/chapters/0/stops/0/photos/0/src");
        assertThat(rows()).isZero();
        assertThat(jdbc.queryForObject("SELECT version FROM trip WHERE id = ?", Long.class, trip)).isZero();
    }

    private int rows() {
        return jdbc.queryForObject("SELECT count(*) FROM photo WHERE id = ?", Integer.class, photo);
    }

    private MvcTestResult putPhotoBack() {
        MvcTestResult read = mvc.get().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
        String document = JsonPath.parse(body(read)).set("$.chapters[0].stops[0].photos", List.of(
                Map.of("src", "/media/" + photo + "/large", "width", 10, "height", 10))).jsonString();
        return mvc.put().uri("/api/v1/trips/" + trip + "/itinerary")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .header(HttpHeaders.IF_MATCH, read.getResponse().getHeader(HttpHeaders.ETAG))
                .contentType(MediaType.APPLICATION_JSON).content(document).exchange();
    }

    private static String body(MvcTestResult result) {
        return new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
    }
}
