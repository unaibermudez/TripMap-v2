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
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class MediaApiTest {

    @Autowired
    private MockMvcTester mvc;

    @Autowired
    private PhotoStorage storage;

    private byte[] jpeg() throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB), "jpg", out);
        return out.toByteArray();
    }

    @Test
    void servesAStoredPhotoWithoutAToken() throws Exception {
        UUID id = UUID.randomUUID();
        byte[] jpeg = jpeg();
        storage.put(PhotoService.key(id, "thumb"), jpeg);

        var response = mvc.get().uri("/media/{id}/thumb", id).exchange().getResponse();

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentType()).isEqualTo("image/jpeg");
        assertThat(response.getContentAsByteArray()).isEqualTo(jpeg);
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("private", "immutable");
    }

    @Test
    void aMissingVariantServesTheLargeOneForAShortWhileAndNeverAsImmutable() throws Exception {
        UUID id = UUID.randomUUID();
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
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("max-age=31536000", "immutable");
        assertThat(mvc.get().uri("/media/{id}/w800", UUID.randomUUID()).exchange().getResponse().getStatus())
                .isEqualTo(404);
        assertThat(mvc.get().uri("/media/{id}/w160", id).exchange().getResponse().getStatus()).isEqualTo(404);
        assertThat(mvc.get().uri("/media/{id}/thumb", id).exchange().getResponse().getStatus()).isEqualTo(404);
    }

    @Test
    void unknownPhotosAndVariantsAreNotFound() throws Exception {
        UUID id = UUID.randomUUID();
        storage.put(PhotoService.key(id, "large"), jpeg());

        assertThat(mvc.get().uri("/media/{id}/large", UUID.randomUUID()).exchange().getResponse().getStatus())
                .isEqualTo(404);
        assertThat(mvc.get().uri("/media/{id}/original", id).exchange().getResponse().getStatus()).isEqualTo(404);
        assertThat(mvc.get().uri("/media/not-a-uuid/large").exchange().getResponse().getStatus()).isNotEqualTo(200);
        assertThat(mvc.get().uri("/media/{id}/..%2F..%2Fetc", id).exchange().getResponse().getStatus())
                .isNotEqualTo(200);
    }
}
