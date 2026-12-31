package com.unaibermudez.tripmap.trips;

import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Carga los viajes de {@link #SEEDS} al arrancar: Islandia y los itinerarios
 * de inspiración del catálogo. Cada uno lo genera su
 * {@code web/scripts/export-*.ts}. Es idempotente por slug: si ya existe no
 * toca el viaje, salvo para añadirle los tramos de carretera de la semilla que
 * le falten, y solo si sigue siendo de {@link #AUTHOR_ID}. Una semilla que ha
 * pasado a otra cuenta queda apuntada en {@code seed_handover} y no se vuelve a
 * crear aunque su dueño la borre. Una que está en la papelera cuenta como que
 * existe. Para recargar una semilla cambiada hay que borrar antes el viaje
 * con un changelog, como hace 11.1 con Dolomitas. Sirve en cada arranque. Las
 * fotos no van en la semilla, solo su {@code src}: los ficheros se suben
 * aparte al almacén de fotos. Se desactiva con
 * {@code tripmap.seed.islandia=false} (el nombre es de cuando solo estaba
 * Islandia).
 */
@Component
@org.springframework.core.annotation.Order(0)
@ConditionalOnProperty(name = "tripmap.seed.islandia", havingValue = "true")
class TripSeeder implements ApplicationRunner {

    /** En orden: lo que se carga antes sale antes en las listas con empate. */
    static final List<String> SEEDS = List.of("seed/islandia-2026.json", "seed/dolomitas-5-dias.json",
            "seed/patagonia-14-dias.json", "seed/oeste-eeuu-15-dias.json", "seed/noruega-14-dias.json",
            "seed/australia-16-dias.json", "seed/namibia-12-dias.json", "seed/escocia-9-dias.json",
            "seed/pirineos-8-dias.json", "seed/marruecos-10-dias.json", "seed/japon-14-dias.json",
            "seed/nueva-zelanda-15-dias.json");

    static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final Logger log = LoggerFactory.getLogger(TripSeeder.class);
    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    record Seed(SeedTrip trip, ItineraryDocument itinerary, List<SeedGeometry> geometries) {
    }

    record SeedTrip(String slug, String title, String description, Trip.Kind kind, LocalDate startDate,
            Trip.Visibility visibility, boolean featured) {
    }

    record SeedGeometry(UUID stopId, RouteSegment.Source source, List<List<Double>> coordinates) {
    }

    private final TripRepository trips;
    private final RouteSegmentRepository routeSegments;
    private final TransactionTemplate tx;
    private final JsonMapper json;

    TripSeeder(TripRepository trips, RouteSegmentRepository routeSegments, TransactionTemplate tx,
            JsonMapper json) {
        this.trips = trips;
        this.routeSegments = routeSegments;
        this.tx = tx;
        this.json = json;
    }

    @Override
    public void run(ApplicationArguments args) throws IOException {
        for (String file : SEEDS) {
            Seed seed = read(file);
            Boolean created = tx.execute(status -> {
                if (trips.existsBySlug(seed.trip().slug())) {
                    backfillRoutes(seed);
                    return false;
                }
                if (trips.isSeedHandedOver(seed.trip().slug())) {
                    return false;
                }
                insert(seed);
                return true;
            });
            if (Boolean.TRUE.equals(created)) {
                log.info("Viaje '{}' cargado", seed.trip().slug());
            }
        }
    }

    private Seed read(String file) throws IOException {
        try (InputStream in = new ClassPathResource(file).getInputStream()) {
            return json.readValue(in, Seed.class);
        }
    }

    private void insert(Seed seed) {
        SeedTrip meta = seed.trip();
        Trip trip = new Trip(AUTHOR_ID, meta.slug(), meta.title(), meta.kind(), meta.visibility());
        trip.setDescription(meta.description());
        trip.setStartDate(meta.startDate());
        trip.setFeatured(meta.featured());

        Map<UUID, SeedGeometry> geometries = seed.geometries().stream()
                .collect(Collectors.toMap(SeedGeometry::stopId, Function.identity()));
        List<RouteSegment> segments = new ArrayList<>();
        Instant now = Instant.now();
        ItineraryDocument.StopDoc previous = null;
        int stopPosition = 0;
        int chapterPosition = 0;
        for (ItineraryDocument.ChapterDoc chapterDoc : seed.itinerary().chapters()) {
            Chapter chapter = trip.addChapter(chapterPosition++, chapterDoc.title(), chapterDoc.color());
            chapter.setSubtitle(chapterDoc.subtitle());
            for (ItineraryDocument.StopDoc doc : chapterDoc.stops()) {
                Stop stop = chapter.addStop(doc.id(), stopPosition++, doc.slug(), doc.name(), doc.title(),
                        doc.country(), point(doc.coords()), doc.dayStart());
                stop.setDayEnd(doc.dayEnd());
                stop.setBody(doc.body());
                stop.setPhotos(doc.photos());
                if (doc.arrivalMode() != null) {
                    stop.setArrival(doc.arrivalMode(), doc.arrivalVia().isEmpty() ? null
                            : WGS84.createMultiPoint(doc.arrivalVia().stream().map(TripSeeder::point)
                                    .toArray(Point[]::new)));
                }
                SeedGeometry geometry = geometries.get(doc.id());
                if (geometry != null && previous != null) {
                    segments.add(segment(geometry, previous, doc, now));
                }
                previous = doc;
            }
        }
        trips.saveAndFlush(trip);
        routeSegments.saveAll(segments);
    }

    /** Añade los tramos de la semilla que el viaje ya guardado no tiene; los que tiene, los respeta. */
    private void backfillRoutes(Seed seed) {
        Trip trip = trips.findBySlug(seed.trip().slug()).orElse(null);
        // El dueño nuevo puede haber cambiado la ruta: sus tramos son cosa suya.
        if (trip == null || !trip.getOwnerId().equals(AUTHOR_ID) || seed.geometries().isEmpty()) {
            return;
        }
        Set<UUID> stored = trip.getChapters().stream().flatMap(c -> c.getStops().stream()).map(Stop::getId)
                .collect(Collectors.toSet());
        Set<UUID> withRoute = routeSegments.findByTripId(trip.getId()).stream().map(RouteSegment::getStopId)
                .collect(Collectors.toSet());
        Map<UUID, SeedGeometry> geometries = seed.geometries().stream()
                .collect(Collectors.toMap(SeedGeometry::stopId, Function.identity()));
        List<RouteSegment> missing = new ArrayList<>();
        Instant now = Instant.now();
        ItineraryDocument.StopDoc previous = null;
        for (ItineraryDocument.ChapterDoc chapter : seed.itinerary().chapters()) {
            for (ItineraryDocument.StopDoc doc : chapter.stops()) {
                SeedGeometry geometry = geometries.get(doc.id());
                if (geometry != null && previous != null && stored.contains(doc.id())
                        && !withRoute.contains(doc.id())) {
                    missing.add(segment(geometry, previous, doc, now));
                }
                previous = doc;
            }
        }
        if (!missing.isEmpty()) {
            routeSegments.saveAll(missing);
            log.info("Viaje '{}': {} tramos de carretera añadidos", seed.trip().slug(), missing.size());
        }
    }

    private static RouteSegment segment(SeedGeometry geometry, ItineraryDocument.StopDoc from,
            ItineraryDocument.StopDoc to, Instant now) {
        return new RouteSegment(to.id(), WGS84.createLineString(geometry.coordinates().stream()
                .map(c -> new Coordinate(c.get(0), c.get(1))).toArray(Coordinate[]::new)),
                geometry.source(), RouteSegment.inputHash(from, to), now);
    }

    private static Point point(List<Double> lngLat) {
        return WGS84.createPoint(new Coordinate(lngLat.get(0), lngLat.get(1)));
    }
}
