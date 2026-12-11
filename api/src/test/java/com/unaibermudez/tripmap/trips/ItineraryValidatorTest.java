package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class ItineraryValidatorTest {

    private final ItineraryValidator validator = new ItineraryValidator();
    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void theIslandiaSeedPassesEveryRule() throws Exception {
        try (InputStream in = getClass().getResourceAsStream("/seed/islandia-2026.json")) {
            JsonNode seed = json.readTree(in);
            ItineraryDocument document = json.treeToValue(seed.get("itinerary"), ItineraryDocument.class);
            assertThat(validator.validate(document)).isEmpty();
        }
    }

    @Test
    void aNullDocumentIsReportedNotThrown() {
        assertThat(validator.validate(null))
                .extracting(ItineraryViolation::code)
                .containsExactly("chapters-empty");
    }

    @Test
    void requireValidThrowsWithAllViolations() {
        ItineraryDocument document = new ItineraryDocument(java.util.List.of());
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> validator.requireValid(document))
                .isInstanceOfSatisfying(ItineraryValidationException.class,
                        e -> assertThat(e.getViolations()).hasSize(1));
    }
}
