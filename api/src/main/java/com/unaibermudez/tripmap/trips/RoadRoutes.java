package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.jobs.JobHandler;
import com.unaibermudez.tripmap.jobs.JobQueue;
import com.unaibermudez.tripmap.routing.Route;
import com.unaibermudez.tripmap.routing.RoutingQuotaExceededException;
import com.unaibermudez.tripmap.routing.RoutingService;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * La carretera de los tramos en coche o autobús: encola un trabajo por cada
 * tramo que no la tiene y, al hacerlo, la pide a {@code routing} y la guarda.
 * Sin ella, el visor dibuja el spline.
 */
@Component
class RoadRoutes implements JobHandler {

    static final String JOB_TYPE = "trips.route";
    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    record RouteJob(UUID tripId, UUID stopId) {
    }

    /** El tramo que llega a {@code to}. */
    private record Leg(ItineraryDocument.StopDoc from, ItineraryDocument.StopDoc to) {

        /** Sin modo es en coche, como lo enseña el visor. */
        boolean byRoad() {
            return to.arrivalMode() == null || to.arrivalMode() == Stop.TravelMode.CAR
                    || to.arrivalMode() == Stop.TravelMode.BUS;
        }

        String hash() {
            return RouteSegment.inputHash(from, to);
        }
    }

    private record Pending(Leg leg, UUID ownerId) {
    }

    private final TripRepository trips;
    private final RouteSegmentRepository segments;
    private final JobQueue queue;
    private final RoutingService routing;
    private final JdbcTemplate jdbc;
    private final JsonMapper json;
    private final TransactionTemplate tx;

    RoadRoutes(TripRepository trips, RouteSegmentRepository segments, JobQueue queue, RoutingService routing,
            JdbcTemplate jdbc, JsonMapper json, PlatformTransactionManager transactionManager) {
        this.trips = trips;
        this.segments = segments;
        this.queue = queue;
        this.routing = routing;
        this.jdbc = jdbc;
        this.json = json;
        this.tx = new TransactionTemplate(transactionManager);
    }

    /** Encola, en la transacción en curso, los tramos por carretera del viaje que no la tienen. */
    void enqueueMissing(Trip trip) {
        Map<UUID, String> stored = segments.findByTripId(trip.getId()).stream()
                .collect(Collectors.toMap(RouteSegment::getStopId, RouteSegment::getInputHash));
        for (Leg leg : legs(trip)) {
            if (leg.byRoad() && !leg.hash().equals(stored.get(leg.to().id()))) {
                queue.enqueueIfAbsent(JOB_TYPE, new RouteJob(trip.getId(), leg.to().id()));
            }
        }
    }

    @Override
    public String type() {
        return JOB_TYPE;
    }

    @Override
    public void handle(String payload) {
        RouteJob job = json.readValue(payload, RouteJob.class);
        Pending pending = tx.execute(status -> pending(job).orElse(null));
        if (pending == null) {
            return;
        }
        List<List<Double>> points = new ArrayList<>();
        points.add(pending.leg().from().coords());
        points.addAll(pending.leg().to().arrivalVia());
        points.add(pending.leg().to().coords());
        // Fuera de la transacción: puede tardar segundos.
        Optional<Route> route;
        try {
            route = routing.drivingRoute(points, pending.ownerId());
        } catch (RoutingQuotaExceededException e) {
            // Mañana habrá cuota otra vez; no es un fallo que gaste intentos.
            queue.enqueueAt(JOB_TYPE, job, Instant.now().truncatedTo(ChronoUnit.DAYS).plus(1, ChronoUnit.DAYS));
            return;
        }
        route.ifPresent(found -> tx.executeWithoutResult(status -> store(job, pending.leg().hash(), found)));
    }

    /** El tramo del trabajo, si sigue existiendo, va por carretera y no la tiene. */
    private Optional<Pending> pending(RouteJob job) {
        Trip trip = trips.findById(job.tripId()).orElse(null);
        if (trip == null) {
            return Optional.empty();
        }
        return legs(trip).stream()
                .filter(leg -> leg.to().id().equals(job.stopId()) && leg.byRoad())
                .filter(leg -> segments.findById(job.stopId())
                        .map(segment -> !segment.getInputHash().equals(leg.hash()))
                        .orElse(true))
                .findFirst()
                .map(leg -> new Pending(leg, trip.getOwnerId()));
    }

    private void store(RouteJob job, String hash, Route route) {
        // Mientras se pedía, el itinerario puede haber cambiado. El bloqueo de la fila del
        // viaje hace esperar a un guardado simultáneo, que escribe en ella lo primero.
        jdbc.queryForList("SELECT version FROM trip WHERE id = ? FOR UPDATE", job.tripId());
        boolean stillValid = pending(job).map(p -> p.leg().hash().equals(hash)).orElse(false);
        if (!stillValid) {
            return;
        }
        RouteSegment segment = new RouteSegment(job.stopId(),
                WGS84.createLineString(route.coordinates().stream()
                        .map(c -> new Coordinate(c.get(0), c.get(1))).toArray(Coordinate[]::new)),
                RouteSegment.Source.OSRM, hash, Instant.now());
        segment.setMetrics(route.distanceM(), (int) Math.round(route.durationS()));
        segments.save(segment);
    }

    private static List<Leg> legs(Trip trip) {
        List<ItineraryDocument.StopDoc> stops = ItineraryDocument.of(trip).chapters().stream()
                .flatMap(chapter -> chapter.stops().stream()).toList();
        List<Leg> legs = new ArrayList<>();
        for (int i = 1; i < stops.size(); i++) {
            legs.add(new Leg(stops.get(i - 1), stops.get(i)));
        }
        return legs;
    }
}
