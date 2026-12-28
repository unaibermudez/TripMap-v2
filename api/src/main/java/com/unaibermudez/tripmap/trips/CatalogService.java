package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import org.locationtech.jts.geom.Point;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * El catálogo de la portada: los viajes que un administrador ha destacado y que
 * son públicos, separados en viajes hechos y plantillas. Cada entrada lleva las
 * paradas y el recorrido simplificado para dibujarlo sin pedir la geometría entera.
 */
@Service
@Transactional(readOnly = true)
class CatalogService {

    /** Puntos del trazado de una entrada: de sobra para una portada y poco que transferir. */
    static final int MAX_TRACE_POINTS = 60;
    /** Entradas por grupo: el catálogo no tiene paginación, así que se acota. */
    static final int MAX_ENTRIES = 24;

    /** La foto de una tarjeta; en la API va aplanada en la entrada porque OpenAPI no tiene un objeto nulable. */
    record Cover(String src, int width, int height, String focus) {
    }

    @Schema(name = "CatalogEntry", description = "Un viaje destacado, con lo justo para pintar su tarjeta.")
    record CatalogEntry(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String slug,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String description,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Fecha del día 1; los itinerarios no la llevan.") LocalDate startDate,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "El último día del viaje.") int days,
            @Schema(requiredMode = RequiredMode.REQUIRED) int stops,
            @Schema(requiredMode = RequiredMode.REQUIRED) int chapters,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Una foto del viaje; nulo si no tiene (los itinerarios).") String coverSrc,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) Integer coverWidth,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) Integer coverHeight,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Punto de interés de la foto, `x% y%`.") String coverFocus,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Posiciones [lng, lat] de las paradas en orden, como mucho "
                            + MAX_TRACE_POINTS + ".") List<List<Double>> trace,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "El recorrido como una sola línea [lng, lat] simplificada, por los tramos "
                            + "guardados y en recta donde no los hay; vacío con menos de dos paradas.")
            List<List<Double>> route) {
    }

    @Schema(name = "Catalog")
    record Catalog(
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Viajes hechos, el más reciente primero.")
            List<CatalogEntry> journeys,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Itinerarios, por orden alfabético.")
            List<CatalogEntry> templates) {
    }

    private final TripRepository trips;

    private final RouteSegmentRepository routeSegments;
    private final JsonMapper json;

    CatalogService(TripRepository trips, RouteSegmentRepository routeSegments, JsonMapper json) {
        this.trips = trips;
        this.routeSegments = routeSegments;
        this.json = json;
    }

    Catalog catalog() {
        List<Trip> featured = trips.findByFeaturedTrueAndVisibility(Trip.Visibility.PUBLIC);
        List<Trip> journeys = featured.stream().filter(trip -> trip.getKind() == Trip.Kind.JOURNEY)
                .sorted(Comparator.comparing(Trip::getStartDate, Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(Trip::getUpdatedAt, Comparator.nullsLast(Comparator.<Instant>reverseOrder()))
                        .thenComparing(Trip::getId))
                .limit(MAX_ENTRIES).toList();
        List<Trip> templates = featured.stream().filter(trip -> trip.getKind() == Trip.Kind.TEMPLATE)
                .sorted(Comparator.comparing(Trip::getTitle, String.CASE_INSENSITIVE_ORDER).thenComparing(Trip::getId))
                .limit(MAX_ENTRIES).toList();
        Map<UUID, List<List<Double>>> routes = routes(Stream.concat(journeys.stream(), templates.stream())
                .map(Trip::getId).toList());
        return new Catalog(
                journeys.stream().map(trip -> entry(trip, routes.getOrDefault(trip.getId(), List.of()))).toList(),
                templates.stream().map(trip -> entry(trip, routes.getOrDefault(trip.getId(), List.of()))).toList());
    }

    private Map<UUID, List<List<Double>>> routes(List<UUID> tripIds) {
        Map<UUID, List<List<Double>>> routes = new HashMap<>();
        for (RouteSegmentRepository.SimplifiedRoute row : routeSegments.findSimplifiedByTripIds(tripIds)) {
            if (row.getGeojson() != null) {
                routes.put(row.getTripId(), json.readValue(row.getGeojson(), GeoJsonLine.class).coordinates());
            }
        }
        return routes;
    }

    private record GeoJsonLine(String type, List<List<Double>> coordinates) {
    }

    private static CatalogEntry entry(Trip trip, List<List<Double>> route) {
        List<Stop> stops = trip.getChapters().stream().flatMap(chapter -> chapter.getStops().stream()).toList();
        int days = stops.stream().mapToInt(stop -> stop.getDayEnd() != null ? stop.getDayEnd() : stop.getDayStart())
                .max().orElse(0);
        Cover cover = cover(stops);
        return new CatalogEntry(trip.getId(), trip.getSlug(), trip.getTitle(), trip.getDescription(),
                trip.getStartDate(), days, stops.size(), trip.getChapters().size(),
                cover == null ? null : cover.src(), cover == null ? null : cover.width(),
                cover == null ? null : cover.height(), cover == null ? null : cover.focus(),
                trace(stops.stream().map(Stop::getPoint).toList(), MAX_TRACE_POINTS), route);
    }

    /**
     * La foto de la tarjeta: la primera apaisada de la parada con más fotos, que suele ser el lugar más
     * fotografiado y no un aeropuerto; si no hay ninguna apaisada, la primera que haya. Sin fotos, nulo.
     */
    static Cover cover(List<Stop> stops) {
        return coverOf(stops.stream().map(stop -> new TripRepository.StopPhotos(null, stop.getPosition(),
                stop.getPoint(), stop.getPhotos())).toList());
    }

    static Cover coverOf(List<TripRepository.StopPhotos> stops) {
        List<TripRepository.StopPhotos> withPhotos = stops.stream().filter(stop -> !stop.photos().isEmpty())
                .sorted(Comparator.comparingInt((TripRepository.StopPhotos stop) -> -stop.photos().size())
                        .thenComparingInt(TripRepository.StopPhotos::position)).toList();
        return withPhotos.stream().flatMap(stop -> stop.photos().stream()).filter(p -> p.width() > p.height())
                .findFirst().or(() -> withPhotos.stream().flatMap(stop -> stop.photos().stream()).findFirst())
                .map(p -> new Cover(p.src(), p.width(), p.height(), p.focus())).orElse(null);
    }

    /** Hasta {@code max} puntos repartidos por igual, siempre con el primero y el último. */
    static List<List<Double>> trace(List<Point> points, int max) {
        List<List<Double>> trace = new ArrayList<>();
        int n = points.size();
        if (n <= max) {
            points.forEach(point -> trace.add(lngLat(point)));
            return trace;
        }
        for (int i = 0; i < max; i++) {
            trace.add(lngLat(points.get(Math.round((float) i * (n - 1) / (max - 1)))));
        }
        return trace;
    }

    private static List<Double> lngLat(Point point) {
        return List.of(point.getX(), point.getY());
    }
}
