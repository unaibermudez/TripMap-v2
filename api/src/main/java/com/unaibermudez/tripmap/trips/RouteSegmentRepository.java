package com.unaibermudez.tripmap.trips;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RouteSegmentRepository extends JpaRepository<RouteSegment, UUID> {
}
