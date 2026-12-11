package com.unaibermudez.tripmap.trips;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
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
 * Carga el viaje a Islandia desde {@code seed/islandia-2026.json} (lo genera
 * {@code web/scripts/export-islandia.ts}). Es idempotente: si el slug ya
 * existe no toca nada, así que sirve en cada arranque. Se desactiva con
 * {@code tripmap.seed.islandia=false}.
 */
@Component
@ConditionalOnProperty(name = "tripmap.seed.islandia", havingValue = "true")
class IslandiaSeeder implements ApplicationRunner {

    static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final Logger log = LoggerFactory.getLogger(IslandiaSeeder.class);
    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    record Seed(SeedTrip trip, ItineraryDocument itinerary, List<SeedGeometry> geometries) {
    }

    record SeedTrip(String slug, String title, Trip.Kind kind, LocalDate startDate, Trip.Visibility visibility,
            boolean featured) {
    }

    record SeedGeometry(UUID stopId, RouteSegment.Source source, List<List<Double>> coordinates) {
    }

    private final TripRepository trips;
    private final RouteSegmentRepository routeSegments;
    private final TransactionTemplate tx;
    private final JsonMapper json;

    IslandiaSeeder(TripRepository trips, RouteSegmentRepository routeSegments, TransactionTemplate tx,
            JsonMapper json) {
        this.trips = trips;
        this.routeSegments = routeSegments;
        this.tx = tx;
        this.json = json;
    }

    @Override
    public void run(ApplicationArguments args) throws IOException {
        Seed seed = read();
        Boolean created = tx.execute(status -> {
            if (trips.existsBySlug(seed.trip().slug())) {
                return false;
            }
            insert(seed);
            return true;
        });
        if (Boolean.TRUE.equals(created)) {
            log.info("Viaje '{}' cargado", seed.trip().slug());
        }
    }

    private Seed read() throws IOException {
        try (InputStream in = new ClassPathResource("seed/islandia-2026.json").getInputStream()) {
            return json.readValue(in, Seed.class);
        }
    }

    private void insert(Seed seed) {
        SeedTrip meta = seed.trip();
        Trip trip = new Trip(AUTHOR_ID, meta.slug(), meta.title(), meta.kind(), meta.visibility());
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
                            : WGS84.createMultiPoint(doc.arrivalVia().stream().map(IslandiaSeeder::point)
                                    .toArray(Point[]::new)));
                }
                SeedGeometry geometry = geometries.get(doc.id());
                if (geometry != null && previous != null) {
                    segments.add(new RouteSegment(doc.id(), WGS84.createLineString(geometry.coordinates().stream()
                            .map(c -> new Coordinate(c.get(0), c.get(1))).toArray(Coordinate[]::new)),
                            geometry.source(), inputHash(previous, doc), now));
                }
                previous = doc;
            }
        }
        trips.saveAndFlush(trip);
        routeSegments.saveAll(segments);
    }

    private static Point point(List<Double> lngLat) {
        return WGS84.createPoint(new Coordinate(lngLat.get(0), lngLat.get(1)));
    }

    /** Hash de lo que produce el tramo: los extremos, el modo y los puntos de paso. */
    private static String inputHash(ItineraryDocument.StopDoc from, ItineraryDocument.StopDoc to) {
        String input = from.coords() + "|" + to.coords() + "|" + to.arrivalMode() + "|" + to.arrivalVia();
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
