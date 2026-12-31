package com.unaibermudez.tripmap.media;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class MediaApiTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private PhotoStorage storage;

    @Autowired
    private JdbcTemplate jdbc;

    /** Una foto en un viaje público: aquí se prueba cómo se sirve; quién la ve, en {@link MediaAccessTest}. */
    private UUID publicPhoto() {
        UUID id = UUID.randomUUID();
        UUID owner = UUID.randomUUID();
        UUID trip = UUID.randomUUID();
        UUID chapter = UUID.randomUUID();
        jdbc.update("INSERT INTO app_user (id, email, role) VALUES (?, ?, 'USER')", owner, "u-" + owner + "@example.com");
        jdbc.update("""
                INSERT INTO trip (id, owner_id, slug, title, kind, visibility, version, created_at, updated_at)
                VALUES (?, ?, ?, 'Viaje', 'JOURNEY', 'PUBLIC', 0, now(), now())""", trip, owner, "viaje-" + trip);
        jdbc.update("INSERT INTO chapter (id, trip_id, position, title, color) VALUES (?, ?, 0, 'c', '#112233')", chapter,
                trip);
        jdbc.update("""
                INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start, body,
                    photos)
                VALUES (?, ?, ?, 0, 's', 'n', 't', 'ES', 'SRID=4326;POINT(1 1)'::geography, 1, '', ?::jsonb)""",
                UUID.randomUUID(), trip, chapter, "[{\"src\":\"/media/" + id + "/large\",\"width\":8,\"height\":8}]");
        return id;
    }

    private byte[] jpeg() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB), "jpg", out);
        return out.toByteArray();
    }

    @Test
    void servesAPublicPhotoWithoutATokenAndAnswers304() throws Exception {
        UUID id = publicPhoto();
        byte[] jpeg = jpeg();
        storage.put(PhotoService.key(id, "thumb"), jpeg);

        var response = mvc.get().uri("/media/{id}/thumb", id).exchange().getResponse();

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentType()).isEqualTo("image/jpeg");
        assertThat(response.getContentAsByteArray()).isEqualTo(jpeg);
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("private", "max-age=604800");
        assertThat(mvc.get().uri("/media/{id}/thumb", id).header(HttpHeaders.IF_NONE_MATCH, "\"thumb\""))
                .hasStatus(304);
    }

    @Test
    void aMissingVariantServesTheLargeOneForAShortWhileAndNeverAsImmutable() throws Exception {
        UUID id = publicPhoto();
        byte[] large = jpeg();
        storage.put(PhotoService.key(id, "large"), large);

        for (String variant : new String[] { "w800", "w1200" }) {
            var response = mvc.get().uri("/media/{id}/{variant}", id, variant).exchange().getResponse();
            assertThat(response.getStatus()).isEqualTo(200);
            assertThat(response.getContentAsByteArray()).isEqualTo(large);
            assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("max-age=300", "private")
                    .doesNotContain("immutable");
        }

        storage.put(PhotoService.key(id, "w800"), new byte[] { 7 });
        var response = mvc.get().uri("/media/{id}/w800", id).exchange().getResponse();
        assertThat(response.getContentAsByteArray()).containsExactly(7);
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("max-age=604800");
        assertThat(mvc.get().uri("/media/{id}/w800", UUID.randomUUID()).exchange().getResponse().getStatus())
                .isEqualTo(404);
        assertThat(mvc.get().uri("/media/{id}/w160", id).exchange().getResponse().getStatus()).isEqualTo(404);
        assertThat(mvc.get().uri("/media/{id}/thumb", id).exchange().getResponse().getStatus()).isEqualTo(404);
    }

    @Test
    void unknownPhotosAndVariantsAreNotFound() throws Exception {
        UUID id = publicPhoto();
        storage.put(PhotoService.key(id, "large"), jpeg());

        assertThat(mvc.get().uri("/media/{id}/large", UUID.randomUUID()).exchange().getResponse().getStatus())
                .isEqualTo(404);
        assertThat(mvc.get().uri("/media/{id}/original", id).exchange().getResponse().getStatus()).isEqualTo(404);
        assertThat(mvc.get().uri("/media/not-a-uuid/large").exchange().getResponse().getStatus()).isNotEqualTo(200);
        assertThat(mvc.get().uri("/media/{id}/..%2F..%2Fetc", id).exchange().getResponse().getStatus())
                .isNotEqualTo(200);
    }
}
