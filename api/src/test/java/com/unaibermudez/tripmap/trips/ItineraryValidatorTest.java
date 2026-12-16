package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class ItineraryValidatorTest {

    private final ItineraryValidator validator = new ItineraryValidator();
    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void everySeedPassesEveryRule() throws Exception {
        // El cargador de arranque no valida: lo que se siembra tiene que cumplir las reglas del servidor.
        for (String file : TripSeeder.SEEDS) {
            try (InputStream in = getClass().getResourceAsStream("/" + file)) {
                JsonNode seed = json.readTree(in);
                ItineraryDocument document = json.treeToValue(seed.get("itinerary"), ItineraryDocument.class);
                assertThat(validator.validate(document)).as(file).isEmpty();
            }
        }
    }

    @Test
    void seededStopIdsAreUniqueAcrossAllSeeds() throws Exception {
        // `stop.id` es la clave primaria: dos semillas con la misma parada harían fallar el arranque.
        List<String> ids = new ArrayList<>();
        for (String file : TripSeeder.SEEDS) {
            try (InputStream in = getClass().getResourceAsStream("/" + file)) {
                json.readTree(in).get("itinerary").get("chapters").forEach(chapter -> chapter.get("stops")
                        .forEach(stop -> ids.add(stop.get("id").asString())));
            }
        }
        assertThat(ids).doesNotHaveDuplicates();
    }

    @Test
    void theDolomitesTemplateIsAFeaturedPublicTemplateWithoutDatesOrPhotos() throws Exception {
        try (InputStream in = getClass().getResourceAsStream("/seed/dolomitas-5-dias.json")) {
            JsonNode seed = json.readTree(in);
            JsonNode trip = seed.get("trip");
            assertThat(trip.get("kind").asString()).isEqualTo("TEMPLATE");
            assertThat(trip.get("visibility").asString()).isEqualTo("PUBLIC");
            assertThat(trip.get("featured").asBoolean()).isTrue();
            assertThat(trip.get("startDate").isNull()).isTrue();
            assertThat(trip.get("description").asString()).isNotBlank();
            // Un tramo de carretera por parada, menos la primera.
            assertThat(seed.get("geometries")).hasSize(8);

            ItineraryDocument document = json.treeToValue(seed.get("itinerary"), ItineraryDocument.class);
            assertThat(document.chapters()).hasSize(3);
            var stops = document.chapters().stream().flatMap(chapter -> chapter.stops().stream()).toList();
            assertThat(stops).hasSize(9).allSatisfy(stop -> assertThat(stop.photos()).isEmpty());
            assertThat(stops.stream().mapToInt(ItineraryDocument.StopDoc::dayStart).max().orElse(0)).isEqualTo(5);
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
