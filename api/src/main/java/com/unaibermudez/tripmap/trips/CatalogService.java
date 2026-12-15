package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.locationtech.jts.geom.Point;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * El catálogo de la portada: los viajes que un administrador ha destacado y que
 * son públicos, separados en viajes hechos y plantillas. Cada entrada lleva un
 * trazado simplificado para dibujar su portada sin pedir la geometría entera.
 */
@Service
@Transactional(readOnly = true)
class CatalogService {

    /** Puntos del trazado de una entrada: de sobra para una portada y poco que transferir. */
    static final int MAX_TRACE_POINTS = 60;
    /** Entradas por grupo: el catálogo no tiene paginación, así que se acota. */
    static final int MAX_ENTRIES = 24;

    @Schema(name = "CatalogEntry", description = "Un viaje destacado, con lo justo para pintar su tarjeta.")
    record CatalogEntry(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String slug,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String description,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Fecha del día 1; las plantillas no la llevan.") LocalDate startDate,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "El último día del viaje.") int days,
            @Schema(requiredMode = RequiredMode.REQUIRED) int stops,
            @Schema(requiredMode = RequiredMode.REQUIRED) int chapters,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Posiciones [lng, lat] de las paradas en orden, como mucho "
                            + MAX_TRACE_POINTS + ".") List<List<Double>> trace) {
    }

    @Schema(name = "Catalog")
    record Catalog(
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Viajes hechos, el más reciente primero.")
            List<CatalogEntry> journeys,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Plantillas, por orden alfabético.")
            List<CatalogEntry> templates) {
    }

    private final TripRepository trips;

    CatalogService(TripRepository trips) {
        this.trips = trips;
    }

    Catalog catalog() {
        List<Trip> featured = trips.findByFeaturedTrueAndVisibility(Trip.Visibility.PUBLIC);
        List<CatalogEntry> journeys = featured.stream().filter(trip -> trip.getKind() == Trip.Kind.JOURNEY)
                .sorted(Comparator.comparing(Trip::getStartDate, Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(Trip::getUpdatedAt, Comparator.nullsLast(Comparator.<Instant>reverseOrder()))
                        .thenComparing(Trip::getId))
                .limit(MAX_ENTRIES).map(CatalogService::entry).toList();
        List<CatalogEntry> templates = featured.stream().filter(trip -> trip.getKind() == Trip.Kind.TEMPLATE)
                .sorted(Comparator.comparing(Trip::getTitle, String.CASE_INSENSITIVE_ORDER).thenComparing(Trip::getId))
                .limit(MAX_ENTRIES).map(CatalogService::entry).toList();
        return new Catalog(journeys, templates);
    }

    private static CatalogEntry entry(Trip trip) {
        List<Stop> stops = trip.getChapters().stream().flatMap(chapter -> chapter.getStops().stream()).toList();
        int days = stops.stream().mapToInt(stop -> stop.getDayEnd() != null ? stop.getDayEnd() : stop.getDayStart())
                .max().orElse(0);
        return new CatalogEntry(trip.getId(), trip.getSlug(), trip.getTitle(), trip.getDescription(),
                trip.getStartDate(), days, stops.size(), trip.getChapters().size(),
                trace(stops.stream().map(Stop::getPoint).toList(), MAX_TRACE_POINTS));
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
