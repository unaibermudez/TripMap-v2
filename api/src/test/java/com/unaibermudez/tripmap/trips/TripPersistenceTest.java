package com.unaibermudez.tripmap.trips;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.LineString;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
@Import(TestcontainersConfiguration.class)
class TripPersistenceTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    @Autowired
    private TripRepository trips;

    @Autowired
    private RouteSegmentRepository routeSegments;

    @Autowired
    private TransactionTemplate tx;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void postgisIsInstalled() {
        assertThat(jdbc.queryForObject("SELECT postgis_lib_version()", String.class)).startsWith("3.");
    }

    @Test
    void savesAndReadsTripWithChaptersStopsAndRouteSegment() {
        Trip trip = new Trip(AUTHOR_ID, "islandia-" + UUID.randomUUID(), "Islandia", Trip.Kind.JOURNEY,
                Trip.Visibility.PUBLIC);
        trip.setStartDate(LocalDate.of(2026, 4, 25));
        Chapter south = trip.addChapter(0, "El sur", "#3b82f6");
        Chapter north = trip.addChapter(1, "El norte", "#ef4444");
        UUID reykjavikId = UUID.randomUUID();
        UUID vikId = UUID.randomUUID();
        UUID akureyriId = UUID.randomUUID();
        south.addStop(reykjavikId, 0, "reykjavik", "Reikiavik", "Llegada", "IS", point(-21.9426, 64.1466), 1);
        Stop vik = south.addStop(vikId, 1, "vik", "Vík", "La costa sur", "IS", point(-19.0060, 63.4186), 2);
        vik.setDayEnd(3);
        vik.setArrival(Stop.TravelMode.CAR, WGS84.createMultiPoint(new Point[] {point(-20.2, 63.7)}));
        Stop akureyri = north.addStop(akureyriId, 2, "akureyri", "Akureyri", "El norte", "IS",
                point(-18.0907, 65.6885), 4);
        akureyri.setArrival(Stop.TravelMode.PLANE, null);
        trips.save(trip);

        LineString road = WGS84.createLineString(new Coordinate[] {
                new Coordinate(-21.9426, 64.1466), new Coordinate(-20.2, 63.7), new Coordinate(-19.0060, 63.4186)});
        RouteSegment segment = new RouteSegment(vikId, road, RouteSegment.Source.OSRM, "abc123", Instant.now());
        segment.setMetrics(186_000.0, 9_000);
        routeSegments.save(segment);

        tx.executeWithoutResult(status -> {
            Trip loaded = trips.findById(trip.getId()).orElseThrow();
            assertThat(loaded.getVersion()).isZero();
            assertThat(loaded.getStartDate()).isEqualTo(LocalDate.of(2026, 4, 25));
            assertThat(loaded.getChapters()).extracting(Chapter::getTitle).containsExactly("El sur", "El norte");
            assertThat(loaded.getChapters().get(0).getStops()).extracting(Stop::getSlug)
                    .containsExactly("reykjavik", "vik");

            Stop loadedVik = loaded.getChapters().get(0).getStops().get(1);
            assertThat(loadedVik.getPoint().getX()).isEqualTo(-19.0060);
            assertThat(loadedVik.getPoint().getY()).isEqualTo(63.4186);
            assertThat(loadedVik.getDayEnd()).isEqualTo(3);
            assertThat(loadedVik.getArrivalMode()).isEqualTo(Stop.TravelMode.CAR);
            assertThat(loadedVik.getArrivalVia().getNumGeometries()).isEqualTo(1);
        });

        // La columna es geography en grados, con la longitud primero.
        assertThat(jdbc.queryForObject("SELECT ST_AsText(point) FROM stop WHERE id = ?", String.class, vikId))
                .isEqualTo("POINT(-19.006 63.4186)");

        RouteSegment loadedSegment = routeSegments.findById(vikId).orElseThrow();
        assertThat(loadedSegment.getGeometry().getNumPoints()).isEqualTo(3);
        assertThat(loadedSegment.getGeometry().getCoordinateN(2).getX()).isEqualTo(-19.0060);
        assertThat(loadedSegment.getSource()).isEqualTo(RouteSegment.Source.OSRM);
        assertThat(loadedSegment.getDistanceM()).isEqualTo(186_000.0);
    }

    @Test
    void deletingTripCascadesToChaptersStopsAndRouteSegments() {
        Trip trip = new Trip(AUTHOR_ID, "plantilla-" + UUID.randomUUID(), "Plantilla", Trip.Kind.TEMPLATE,
                Trip.Visibility.PRIVATE);
        UUID stopId = UUID.randomUUID();
        trip.addChapter(0, "Único", "#000000")
                .addStop(stopId, 0, "inicio", "Inicio", "Inicio", "ES", point(-2.9350, 43.2630), 1);
        trips.save(trip);
        routeSegments.save(new RouteSegment(stopId,
                WGS84.createLineString(new Coordinate[] {new Coordinate(-3, 43), new Coordinate(-2.935, 43.263)}),
                RouteSegment.Source.SPLINE, "h", Instant.now()));

        jdbc.update("DELETE FROM trip WHERE id = ?", trip.getId());

        assertThat(jdbc.queryForObject("SELECT count(*) FROM stop WHERE id = ?", Integer.class, stopId)).isZero();
        assertThat(routeSegments.findById(stopId)).isEmpty();
    }

    private static Point point(double lng, double lat) {
        return WGS84.createPoint(new Coordinate(lng, lat));
    }
}
