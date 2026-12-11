package com.unaibermudez.tripmap.trips;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.Point;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Lectura de los viajes públicos: solo los de visibilidad {@code PUBLIC}. */
@Service
@Transactional(readOnly = true)
class PublicTripService {

    /** Metadatos del viaje y su itinerario. */
    record TripView(UUID id, String slug, String title, String description, Trip.Kind kind, LocalDate startDate,
            Trip.Visibility visibility, boolean featured, long version, ItineraryDocument itinerary) {
    }

    /** GeoJSON FeatureCollection con un LineString por tramo, y el ETag que lo identifica. */
    record Geometry(Map<String, Object> featureCollection, String etag) {
    }

    private final TripRepository trips;
    private final RouteSegmentRepository routeSegments;

    PublicTripService(TripRepository trips, RouteSegmentRepository routeSegments) {
        this.trips = trips;
        this.routeSegments = routeSegments;
    }

    Optional<TripView> findTrip(String slug) {
        return findPublic(slug).map(trip -> new TripView(trip.getId(), trip.getSlug(), trip.getTitle(),
                trip.getDescription(), trip.getKind(), trip.getStartDate(), trip.getVisibility(),
                trip.isFeatured(), trip.getVersion(), toDocument(trip)));
    }

    Optional<Geometry> findGeometry(String slug) {
        return findPublic(slug).map(trip -> {
            List<RouteSegment> segments = routeSegments.findByTripId(trip.getId());
            List<Map<String, Object>> features = new ArrayList<>();
            MessageDigest digest = sha256();
            for (RouteSegment segment : segments) {
                digest.update(segment.getInputHash().getBytes(StandardCharsets.UTF_8));
                features.add(Map.of(
                        "type", "Feature",
                        "properties", Map.of("stopId", segment.getStopId(), "source", segment.getSource()),
                        "geometry", Map.of(
                                "type", "LineString",
                                "coordinates", lngLat(segment))));
            }
            // La versión cambia al editar el itinerario; el hash, al recalcular un tramo.
            String etag = "W/\"" + trip.getVersion() + "-"
                    + HexFormat.of().formatHex(digest.digest(), 0, 8) + "\"";
            return new Geometry(Map.of("type", "FeatureCollection", "features", features), etag);
        });
    }

    private Optional<Trip> findPublic(String slug) {
        return trips.findBySlug(slug).filter(trip -> trip.getVisibility() == Trip.Visibility.PUBLIC);
    }

    private static ItineraryDocument toDocument(Trip trip) {
        return new ItineraryDocument(trip.getChapters().stream()
                .map(chapter -> new ItineraryDocument.ChapterDoc(chapter.getId(), chapter.getTitle(),
                        chapter.getSubtitle(), chapter.getColor(),
                        chapter.getStops().stream().map(PublicTripService::toDocument).toList()))
                .toList());
    }

    private static ItineraryDocument.StopDoc toDocument(Stop stop) {
        List<List<Double>> via = new ArrayList<>();
        if (stop.getArrivalVia() != null) {
            for (int i = 0; i < stop.getArrivalVia().getNumGeometries(); i++) {
                via.add(lngLat((Point) stop.getArrivalVia().getGeometryN(i)));
            }
        }
        return new ItineraryDocument.StopDoc(stop.getId(), stop.getSlug(), stop.getName(), stop.getTitle(),
                stop.getCountry(), lngLat(stop.getPoint()), stop.getDayStart(), stop.getDayEnd(), stop.getBody(),
                stop.getArrivalMode(), via, stop.getPhotos());
    }

    private static List<Double> lngLat(Point point) {
        return List.of(point.getX(), point.getY());
    }

    private static List<List<Double>> lngLat(RouteSegment segment) {
        List<List<Double>> coordinates = new ArrayList<>();
        for (Coordinate c : segment.getGeometry().getCoordinates()) {
            coordinates.add(List.of(c.x, c.y));
        }
        return coordinates;
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
