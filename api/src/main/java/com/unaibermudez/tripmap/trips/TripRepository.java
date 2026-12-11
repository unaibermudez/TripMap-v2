package com.unaibermudez.tripmap.trips;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TripRepository extends JpaRepository<Trip, UUID> {

    Optional<Trip> findBySlug(String slug);

    boolean existsBySlug(String slug);
}
