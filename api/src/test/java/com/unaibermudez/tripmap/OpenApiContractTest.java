package com.unaibermudez.tripmap;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * Escribe {@code api/openapi.json}, el contrato del que salen los tipos de
 * {@code web/}. Las claves van ordenadas para que el fichero no cambie si el
 * contrato no cambia; la CI falla si lo generado difiere de lo versionado.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class OpenApiContractTest {

    private static final Path OUTPUT = Path.of("openapi.json");

    @Autowired
    private MockMvcTester mvc;

    @Test
    void writesTheOpenApiDocument() throws Exception {
        MvcTestResult result = mvc.get().uri("/v3/api-docs").exchange();
        assertThat(result).hasStatus(HttpStatus.OK);

        JsonMapper mapper = JsonMapper.builder()
                .enable(SerializationFeature.INDENT_OUTPUT)
                .enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS)
                .build();
        Object document = mapper.readValue(result.getResponse().getContentAsString(), Object.class);
        // En Windows Jackson separa con \r\n; el fichero versionado usa solo \n.
        String formatted = (mapper.writeValueAsString(document) + "\n")
                .replace("\r\n", "\n")
                .replace('\r', '\n');

        assertThat(formatted).contains("/api/v1/public/trips/{slug}/geometry");
        Files.writeString(OUTPUT, formatted, StandardCharsets.UTF_8);
    }

    @Test
    void servesSwaggerUi() {
        assertThat(mvc.get().uri("/swagger-ui/index.html")).hasStatus(HttpStatus.OK);
    }
}
