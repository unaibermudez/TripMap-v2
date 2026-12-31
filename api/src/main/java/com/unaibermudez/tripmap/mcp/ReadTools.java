package com.unaibermudez.tripmap.mcp;

import com.unaibermudez.tripmap.identity.McpScope;
import com.unaibermudez.tripmap.trips.ItineraryDocument.ChapterDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.PhotoDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.StopDoc;
import com.unaibermudez.tripmap.trips.OwnedTrips;
import com.unaibermudez.tripmap.trips.Stop;
import com.unaibermudez.tripmap.trips.Trip;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Las herramientas de lectura. De las fotos solo salen cuántas hay y sus pies: ni la dirección ni la
 * fecha, y la posición original ni siquiera llega aquí.
 */
@Configuration
@ConditionalOnBooleanProperty("tripmap.mcp.enabled")
class ReadTools {

    /**
     * A partir de cuántos caracteres de JSON se parte un viaje, porque los asistentes cortan o rechazan las
     * respuestas muy largas. No es un máximo: el índice sale entero, una parada que pase ella sola también, y el
     * protocolo vuelve a escapar el texto.
     */
    static final int MAX_CHARS = 60_000;

    record StopView(UUID id, String slug, String name, String title, String country, List<Double> coords,
            Integer dayStart, Integer dayEnd, String body, Stop.TravelMode arrivalMode, List<List<Double>> arrivalVia,
            int photoCount, List<String> photoCaptions) {
    }

    record ChapterView(UUID id, String title, String subtitle, String color, List<StopView> stops) {
    }

    record ChapterEntry(UUID id, String title, String subtitle, int stopCount) {
    }

    record TripView(UUID id, String title, String description, LocalDate startDate, Trip.Visibility visibility,
            long version, List<ChapterView> chapters) {
    }

    record TripIndex(UUID id, String title, String description, LocalDate startDate, Trip.Visibility visibility,
            long version, String note, List<ChapterEntry> chapters) {
    }

    /** {@code nextStop}, desde qué parada seguir leyendo el capítulo; nulo si ya está entero. */
    record ChapterPage(UUID id, long version, ChapterView chapter, int firstStop, int stopCount, Integer nextStop) {
    }

    private final OwnedTrips trips;
    private final JsonMapper json;

    ReadTools(OwnedTrips trips, JsonMapper json) {
        this.trips = trips;
        this.json = json;
    }

    @Bean
    McpTool listTrips() {
        return new McpTool("list_trips", "Ver mis viajes", """
                Los viajes de la persona, del último cambiado al primero, de 20 en 20: id, título, fecha de inicio, \
                días y visibilidad. No salen los de la papelera.""",
                McpScope.WRITE, true, false,
                schema(Map.of("page", Map.of("type", "integer", "minimum", 0, "maximum", 10_000,
                        "description", "Página, desde la 0.")), List.of()),
                arguments -> trips.list(number(arguments, "page", 0)));
    }

    @Bean
    McpTool getTrip() {
        return new McpTool("get_trip", "Leer un viaje", """
                Un viaje de la persona con su ruta: capítulos, paradas en orden, cómo se llega a cada una y su \
                relato. Las fechas son días del viaje, desde el 1; las coordenadas, [longitud, latitud]. Si es muy \
                largo devuelve solo el índice, y cada capítulo se pide con `chapter`.""",
                McpScope.WRITE, true, false,
                schema(Map.of(
                        "id", Map.of("type", "string", "description", "El id del viaje."),
                        "chapter", Map.of("type", "string", "description", "El id de un capítulo, para leer solo ese."),
                        "from_stop", Map.of("type", "integer", "minimum", 1, "maximum", 10_000, "description",
                                "Con `chapter`: desde qué parada seguir, la de `nextStop`.")), List.of("id")),
                this::read);
    }

    private Object read(Map<String, Object> arguments) {
        OwnedTrips.Details trip = trips.get(uuid(arguments, "id", "Viaje no encontrado"));
        List<ChapterDoc> chapters = trip.itinerary().chapters();
        if (arguments.get("chapter") != null) {
            UUID chapterId = uuid(arguments, "chapter", "Capítulo no encontrado");
            return chapters.stream().filter(chapter -> chapter.id().equals(chapterId)).findFirst()
                    .map(chapter -> page(trip, chapter, number(arguments, "from_stop", 1)))
                    .orElseThrow(() -> notFound("Capítulo no encontrado"));
        }
        TripView whole = new TripView(trip.id(), trip.title(), trip.description(), trip.startDate(),
                trip.visibility(), trip.version(), chapters.stream()
                        .map(chapter -> view(chapter, chapter.stops().stream().map(ReadTools::view).toList())).toList());
        if (length(whole) <= MAX_CHARS) {
            return whole;
        }
        return new TripIndex(trip.id(), trip.title(), trip.description(), trip.startDate(), trip.visibility(),
                trip.version(), "El viaje es largo y esto es solo el índice: pide cada capítulo con `chapter`.",
                chapters.stream().map(chapter -> new ChapterEntry(chapter.id(), chapter.title(), chapter.subtitle(),
                        chapter.stops().size())).toList());
    }

    /** Las paradas del capítulo hasta {@link #MAX_CHARS}, y siempre al menos una para que se pueda avanzar. */
    private ChapterPage page(OwnedTrips.Details trip, ChapterDoc chapter, int from) {
        List<StopView> stops = new ArrayList<>();
        int chars = 2_000;
        int next = from;
        for (StopDoc stop : chapter.stops().stream().skip(from - 1L).toList()) {
            StopView view = view(stop);
            chars += length(view) + 1;
            if (chars > MAX_CHARS && !stops.isEmpty()) {
                break;
            }
            stops.add(view);
            next++;
        }
        int total = chapter.stops().size();
        return new ChapterPage(trip.id(), trip.version(), view(chapter, stops), from, total,
                next <= total ? next : null);
    }

    private int length(Object value) {
        return json.writeValueAsString(value).length();
    }

    private static ChapterView view(ChapterDoc chapter, List<StopView> stops) {
        return new ChapterView(chapter.id(), chapter.title(), chapter.subtitle(), chapter.color(), stops);
    }

    private static StopView view(StopDoc stop) {
        return new StopView(stop.id(), stop.slug(), stop.name(), stop.title(), stop.country(), stop.coords(),
                stop.dayStart(), stop.dayEnd(), stop.body(),
                stop.arrivalMode(), stop.arrivalVia(), stop.photos().size(),
                stop.photos().stream().map(PhotoDoc::caption).filter(caption -> caption != null && !caption.isBlank())
                        .toList());
    }

    private static Map<String, Object> schema(Map<String, Object> properties, List<String> required) {
        return Map.of("type", "object", "properties", properties, "required", required, "additionalProperties", false);
    }

    private static int number(Map<String, Object> arguments, String name, int fallback) {
        return arguments.get(name) instanceof Number number ? number.intValue() : fallback;
    }

    /** Un id mal escrito contesta lo mismo que uno que no existe. */
    private static UUID uuid(Map<String, Object> arguments, String name, String notFound) {
        try {
            return UUID.fromString(String.valueOf(arguments.get(name)));
        } catch (IllegalArgumentException e) {
            throw notFound(notFound);
        }
    }

    private static ResponseStatusException notFound(String reason) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, reason);
    }
}
