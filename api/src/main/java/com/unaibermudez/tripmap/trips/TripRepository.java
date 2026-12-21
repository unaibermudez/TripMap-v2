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

    Page<Trip> findByVisibilityNot(Trip.Visibility visibility, Pageable pageable);

    /** Pasa a privados y quita del catálogo todo lo publicado de una persona; sube la versión. */
    @Modifying
    @Query("""
            update Trip t set t.visibility = com.unaibermudez.tripmap.trips.Trip.Visibility.PRIVATE,
                t.featured = false, t.version = t.version + 1, t.updatedAt = current_timestamp
            where t.ownerId = :ownerId
              and (t.visibility <> com.unaibermudez.tripmap.trips.Trip.Visibility.PRIVATE or t.featured = true)""")
    int unpublishAllOf(UUID ownerId);

    /** Los viajes públicos destacados, con sus capítulos y paradas por carga perezosa dentro de la transacción. */
    List<Trip> findByFeaturedTrueAndVisibility(Trip.Visibility visibility);

    /** Una fila de «Mis viajes» antes de añadirle portada y trazo. */
    record TripRow(UUID id, String slug, String title, Trip.Kind kind, Trip.Visibility visibility,
            java.time.LocalDate startDate, long stopCount, java.time.Instant updatedAt, long version, Integer days,
            long chapters) {
    }

    @Query(value = """
            select new com.unaibermudez.tripmap.trips.TripRepository$TripRow(t.id, t.slug, t.title, t.kind,
                t.visibility, t.startDate, (select count(s) from Stop s where s.trip = t), t.updatedAt, t.version,
                (select coalesce(max(coalesce(s.dayEnd, s.dayStart)), 0) from Stop s where s.trip = t),
                (select count(c) from Chapter c where c.trip = t))
            from Trip t
            where t.ownerId = :ownerId
            order by t.updatedAt desc, t.id""",
            countQuery = "select count(t) from Trip t where t.ownerId = :ownerId")
    Page<TripRow> findSummariesByOwner(UUID ownerId, Pageable pageable);

    /** Lo mínimo de las paradas de varios viajes para la portada y el trazo: sin relato ni el resto. */
    record StopPhotos(UUID tripId, int position, org.locationtech.jts.geom.Point point,
            List<ItineraryDocument.PhotoDoc> photos) {
    }

    @Query("""
            select new com.unaibermudez.tripmap.trips.TripRepository$StopPhotos(s.trip.id, s.position, s.point, s.photos)
            from Stop s where s.trip.id in :tripIds order by s.trip.id, s.position""")
    List<StopPhotos> findStopPhotosByTripIds(java.util.Collection<UUID> tripIds);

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
