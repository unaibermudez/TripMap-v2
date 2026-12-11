package com.unaibermudez.tripmap.trips;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface RouteSegmentRepository extends JpaRepository<RouteSegment, UUID> {

    /** Los tramos del viaje en el orden de sus paradas de llegada. */
    @Query("""
            select rs from RouteSegment rs, Stop s
            where s.id = rs.stopId and s.trip.id = :tripId
            order by s.position
            """)
    List<RouteSegment> findByTripId(UUID tripId);
}
