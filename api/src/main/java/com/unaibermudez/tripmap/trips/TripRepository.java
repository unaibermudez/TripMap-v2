package com.unaibermudez.tripmap.trips;

import java.util.List;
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

    List<Trip> findByOwnerIdOrderByCreatedAtAsc(UUID ownerId);

    /** Los viajes públicos destacados, con sus capítulos y paradas por carga perezosa dentro de la transacción. */
    List<Trip> findByFeaturedTrueAndVisibility(Trip.Visibility visibility);

    @Query(value = """
            select new com.unaibermudez.tripmap.trips.TripSummary(t.id, t.slug, t.title, t.kind, t.visibility,
                t.startDate, (select count(s) from Stop s where s.trip = t), t.updatedAt, t.version)
            from Trip t
            where t.ownerId = :ownerId
            order by t.updatedAt desc, t.id""",
            countQuery = "select count(t) from Trip t where t.ownerId = :ownerId")
    Page<TripSummary> findSummariesByOwner(UUID ownerId, Pageable pageable);

    /**
     * Los slugs que son {@code base} o {@code base-<algo>}, para calcular el siguiente libre de una vez.
     * {@code base} solo lleva minúsculas, números y guiones, así que no necesita escapar el LIKE.
     */
    @Query("select t.slug from Trip t where t.slug = :base or t.slug like concat(:base, '-%')")
    List<String> findSlugsFrom(String base);

    /**
     * Borra el viaje; capítulos, paradas y tramos caen con él por las FK en cascada. Devuelve cuántas
     * filas borró: 0 si otra petición se le adelantó.
     */
    @Modifying
    @Query("delete from Trip t where t.id = :id")
    int deleteTrip(UUID id);
}
