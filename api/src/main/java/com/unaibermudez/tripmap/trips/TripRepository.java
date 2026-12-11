package com.unaibermudez.tripmap.trips;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface TripRepository extends JpaRepository<Trip, UUID> {

    Optional<Trip> findBySlug(String slug);

    boolean existsBySlug(String slug);

    @Query(value = """
            select new com.unaibermudez.tripmap.trips.TripSummary(t.id, t.slug, t.title, t.kind, t.visibility,
                t.startDate, (select count(s) from Stop s where s.trip = t), t.updatedAt, t.version)
            from Trip t
            where t.ownerId = :ownerId
            order by t.updatedAt desc, t.id""",
            countQuery = "select count(t) from Trip t where t.ownerId = :ownerId")
    Page<TripSummary> findSummariesByOwner(UUID ownerId, Pageable pageable);

    /** Borra el viaje; capítulos, paradas y tramos caen con él por las FK en cascada. */
    @Modifying
    @Query("delete from Trip t where t.id = :id")
    void deleteTrip(UUID id);
}
