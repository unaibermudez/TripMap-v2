package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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

    /** El parque de Uluru y Kata Tjuta pide un permiso para publicar fotos hechas dentro, así que no las hay. */
    private static final List<String> PARK_WITH_PHOTO_PERMIT = List.of("uluru", "kata-tjuta");

    @ParameterizedTest
    @CsvSource({ "dolomitas-5-dias, 5, 14", "patagonia-14-dias, 14, 19", "oeste-eeuu-15-dias, 15, 18",
            "noruega-14-dias, 14, 19", "australia-16-dias, 16, 16", "namibia-12-dias, 12, 14",
            "escocia-9-dias, 9, 17", "pirineos-8-dias, 8, 17", "marruecos-10-dias, 10, 15",
            "japon-14-dias, 14, 18", "nueva-zelanda-15-dias, 15, 19" })
    void theInspirationItinerariesAreFeaturedPublicTemplatesWithPhotosAndRoutes(String slug, int days, int stopCount)
            throws Exception {
        assertThat(TripSeeder.SEEDS).contains("seed/" + slug + ".json");
        try (InputStream in = getClass().getResourceAsStream("/seed/" + slug + ".json")) {
            JsonNode seed = json.readTree(in);
            JsonNode trip = seed.get("trip");
            assertThat(trip.get("slug").asString()).isEqualTo(slug);
            assertThat(trip.get("title").asString()).endsWith("en " + days + " días");
            assertThat(trip.get("kind").asString()).isEqualTo("TEMPLATE");
            assertThat(trip.get("visibility").asString()).isEqualTo("PUBLIC");
            assertThat(trip.get("featured").asBoolean()).isTrue();
            assertThat(trip.get("startDate").isNull()).isTrue();
            assertThat(trip.get("description").asString()).isNotBlank();

            ItineraryDocument document = json.treeToValue(seed.get("itinerary"), ItineraryDocument.class);
            assertThat(document.chapters()).hasSize(3);
            var stops = document.chapters().stream().flatMap(chapter -> chapter.stops().stream()).toList();
            assertThat(stops).hasSize(stopCount).allSatisfy(stop -> assertThat(stop.photos()).as(stop.slug())
                    .hasSizeBetween(PARK_WITH_PHOTO_PERMIT.contains(stop.slug()) ? 0 : 2, 4)
                    .allSatisfy(photo -> assertThat(photo.src()).matches("/media/[0-9a-f-]{36}/large")));
            assertThat(stops.stream().mapToInt(stop -> stop.dayEnd() == null ? stop.dayStart() : stop.dayEnd()).max().orElse(0)).isEqualTo(days);
            // Un tramo de carretera por cada llegada en coche o autobús, y ninguno más.
            List<String> byRoad = stops.stream()
                    .filter(stop -> List.of("car", "bus").contains(String.valueOf(stop.arrivalMode()).toLowerCase()))
                    .map(stop -> stop.id().toString()).toList();
            List<String> withRoute = new ArrayList<>();
            seed.get("geometries").forEach(geometry -> withRoute.add(geometry.get("stopId").asString()));
            assertThat(withRoute).containsExactlyInAnyOrderElementsOf(byRoad);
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
