package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.PublicAuthors;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import org.locationtech.jts.geom.Coordinate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Lectura de los viajes públicos: solo los de visibilidad {@code PUBLIC}. */
@Service
@Transactional(readOnly = true)
class PublicTripService {

    private final TripRepository trips;
    private final RouteSegmentRepository routeSegments;
    private final PublicAuthors authors;

    PublicTripService(TripRepository trips, RouteSegmentRepository routeSegments, PublicAuthors authors) {
        this.trips = trips;
        this.routeSegments = routeSegments;
        this.authors = authors;
    }

    Optional<TripView> findTrip(String slug) {
        return findPublic(slug).map(this::view);
    }

    /** {@link #findTrip} con el autor, que solo se da por la dirección pública. */
    Optional<PublicTripView> findTripWithAuthor(String slug) {
        return findPublic(slug).map(trip -> PublicTripView.of(view(trip),
                authors.findById(trip.getOwnerId()).orElse(null)));
    }

    Optional<GeometryView> findGeometry(String slug) {
        return findPublic(slug).map(this::geometry);
    }

    /** El viaje con su itinerario, sea cual sea el camino por el que se ha llegado a él. */
    TripView view(Trip trip) {
        return new TripView(trip.getId(), trip.getSlug(), trip.getTitle(),
                trip.getDescription(), trip.getKind(), trip.getStartDate(), trip.getVisibility(),
                trip.isFeatured(), trip.getVersion(), ItineraryDocument.of(trip));
    }

    GeometryView geometry(Trip trip) {
        List<RouteSegment> segments = routeSegments.findByTripId(trip.getId());
        List<TripGeometry.SegmentFeature> features = new ArrayList<>();
        MessageDigest digest = sha256();
        for (RouteSegment segment : segments) {
            digest.update(segment.getInputHash().getBytes(StandardCharsets.UTF_8));
            features.add(new TripGeometry.SegmentFeature("Feature",
                    new TripGeometry.SegmentProperties(segment.getStopId(), segment.getSource(),
                            segment.getDistanceM(), segment.getDurationS()),
                    new TripGeometry.LineStringGeometry("LineString", lngLat(segment))));
        }
        // La versión cambia al editar el itinerario; el hash, al recalcular un tramo.
        String etag = "W/\"" + trip.getVersion() + "-"
                + HexFormat.of().formatHex(digest.digest(), 0, 8) + "\"";
        return new GeometryView(new TripGeometry("FeatureCollection", features), etag);
    }

    private Optional<Trip> findPublic(String slug) {
        return trips.findBySlug(slug).filter(trip -> trip.getVisibility() == Trip.Visibility.PUBLIC);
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
