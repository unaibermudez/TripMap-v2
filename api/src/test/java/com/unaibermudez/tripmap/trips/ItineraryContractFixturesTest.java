package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Recorre {@code contract-fixtures/itinerary}: los mismos casos pasan en Vitest. */
class ItineraryContractFixturesTest {

    private static final Path ROOT = Path.of("..", "contract-fixtures", "itinerary");
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final ItineraryValidator VALIDATOR = new ItineraryValidator();

    static Stream<Arguments> valid() throws IOException {
        return fixtures("valid");
    }

    static Stream<Arguments> invalid() throws IOException {
        return fixtures("invalid");
    }

    private static Stream<Arguments> fixtures(String kind) throws IOException {
        try (Stream<Path> files = Files.list(ROOT.resolve(kind))) {
            List<Path> sorted = files.filter(p -> p.toString().endsWith(".json")).sorted().toList();
            assertThat(sorted).as("fixtures en %s", kind).isNotEmpty();
            return sorted.stream().map(p -> Arguments.of(p.getFileName().toString(), p)).toList().stream();
        }
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("valid")
    void validFixtureHasNoViolations(String name, Path file) {
        ItineraryDocument document = document(JSON.readTree(file.toFile()));
        assertThat(VALIDATOR.validate(document)).isEmpty();
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("invalid")
    void invalidFixtureYieldsExactlyTheExpectedViolations(String name, Path file) {
        JsonNode fixture = JSON.readTree(file.toFile());
        if (fixture.path("parseError").asBoolean(false)) {
            assertThatThrownBy(() -> document(fixture)).isInstanceOf(JacksonException.class);
            return;
        }
        List<String> expected = new ArrayList<>();
        fixture.get("expected").forEach(e -> expected.add(e.get("pointer").asString() + " " + e.get("code").asString()));
        assertThat(expected).as("el fixture inválido declara qué espera").isNotEmpty();

        List<String> actual = VALIDATOR.validate(document(fixture)).stream()
                .map(v -> v.pointer() + " " + v.code())
                .toList();
        assertThat(actual).containsExactlyInAnyOrderElementsOf(expected);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("invalid")
    void everyViolationCarriesAMessage(String name, Path file) {
        JsonNode fixture = JSON.readTree(file.toFile());
        if (fixture.path("parseError").asBoolean(false)) {
            return;
        }
        assertThat(VALIDATOR.validate(document(fixture)))
                .allSatisfy(v -> assertThat(v.message()).isNotBlank());
    }

    private static ItineraryDocument document(JsonNode fixture) {
        return JSON.treeToValue(fixture.get("document"), ItineraryDocument.class);
    }
}
