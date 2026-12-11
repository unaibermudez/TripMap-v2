package com.unaibermudez.tripmap.trips;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import org.locationtech.jts.geom.Coordinate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Lectura de los viajes públicos: solo los de visibilidad {@code PUBLIC}. */
@Service
@Transactional(readOnly = true)
class PublicTripService {

    /** Metadatos del viaje y su itinerario. */
    @Schema(name = "TripView", description = "Un viaje con sus metadatos y su itinerario.")
    record TripView(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Identificador de la URL pública.")
            String slug,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String description,
            @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Kind kind,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Fecha del día 1; sin ella (una plantilla) se muestra «Día N».")
            LocalDate startDate,
            @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Visibility visibility,
            @Schema(requiredMode = RequiredMode.REQUIRED) boolean featured,
            @Schema(requiredMode = RequiredMode.REQUIRED) long version,
            @Schema(requiredMode = RequiredMode.REQUIRED) ItineraryDocument itinerary) {
    }

    /** La geometría y el ETag que la identifica. */
    record Geometry(TripGeometry featureCollection, String etag) {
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
                trip.isFeatured(), trip.getVersion(), ItineraryDocument.of(trip)));
    }

    Optional<Geometry> findGeometry(String slug) {
        return findPublic(slug).map(trip -> {
            List<RouteSegment> segments = routeSegments.findByTripId(trip.getId());
            List<TripGeometry.SegmentFeature> features = new ArrayList<>();
            MessageDigest digest = sha256();
            for (RouteSegment segment : segments) {
                digest.update(segment.getInputHash().getBytes(StandardCharsets.UTF_8));
                features.add(new TripGeometry.SegmentFeature("Feature",
                        new TripGeometry.SegmentProperties(segment.getStopId(), segment.getSource()),
                        new TripGeometry.LineStringGeometry("LineString", lngLat(segment))));
            }
            // La versión cambia al editar el itinerario; el hash, al recalcular un tramo.
            String etag = "W/\"" + trip.getVersion() + "-"
                    + HexFormat.of().formatHex(digest.digest(), 0, 8) + "\"";
            return new Geometry(new TripGeometry("FeatureCollection", features), etag);
        });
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
