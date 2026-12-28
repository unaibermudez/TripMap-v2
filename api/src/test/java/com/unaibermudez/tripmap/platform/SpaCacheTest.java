package com.unaibermudez.tripmap.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** Solo los ficheros con hash de {@code /assets} se guardan en el navegador. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class SpaCacheTest {

    @Autowired
    private MockMvcTester mvc;

    @Test
    void cachesAHashedAssetForAYear() {
        MvcTestResult result = mvc.get().uri("/assets/app-3f2a9c1b.js").secure(true).exchange();
        assertThat(result).hasStatus(HttpStatus.OK);
        assertThat(cacheControl(result)).isEqualTo("max-age=31536000, public, immutable");
        // Solo cambia la caché: las demás cabeceras de seguridad siguen.
        assertThat(result).headers()
                .hasValue("X-Content-Type-Options", "nosniff")
                .hasValue("X-Frame-Options", "DENY")
                .hasValue("X-XSS-Protection", "0")
                .containsHeader("Strict-Transport-Security");
    }

    @Test
    void doesNotCacheTheHtmlOrTheApi() {
        for (String uri : new String[] {"/", "/mis-viajes", "/t/islandia-2026", "/api/v1/public/trips/islandia-2026"}) {
            MvcTestResult result = mvc.get().uri(uri).exchange();
            assertThat(result).hasStatus(HttpStatus.OK);
            assertThat(cacheControl(result)).as(uri).contains("no-store").doesNotContain("immutable");
        }
    }

    @Test
    void doesNotCacheAMissingAsset() {
        MvcTestResult result = mvc.get().uri("/assets/app-00000000.js").exchange();
        assertThat(result).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(cacheControl(result)).contains("no-store").doesNotContain("immutable");
    }

    private static String cacheControl(MvcTestResult result) {
        return result.getResponse().getHeader(HttpHeaders.CACHE_CONTROL);
    }
}
