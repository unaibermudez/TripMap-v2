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

    /** Si la semilla de ese slug ya pasó a otra cuenta (changelog 15.8b). */
    @Query(value = "SELECT EXISTS (SELECT 1 FROM seed_handover WHERE slug = :slug)", nativeQuery = true)
    boolean isSeedHandedOver(String slug);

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

    /** Los viajes con esa foto en alguna parada. Va en cada petición a {@code /media}: usa {@code stop_photos_idx}. */
    @Query(value = """
            SELECT t.* FROM trip t WHERE t.id IN (SELECT s.trip_id FROM stop s
                WHERE s.photos @> jsonb_build_array(jsonb_build_object('src', CAST(:src AS text))))""",
            nativeQuery = true)
    List<Trip> findContainingPhoto(String src);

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

    /** Una tarjeta de las listas públicas antes de añadirle portada, punto y autor. */
    record CardRow(UUID id, UUID ownerId, String slug, String title, String description, Trip.Kind kind,
            java.time.LocalDate startDate, long stopCount, Integer days) {
    }

    /**
     * Lo que sale en las listas públicas: viajes públicos de cuentas activas y con el correo verificado (ver
     * {@code PublicAuthors}). El estado de la cuenta se mira aquí, en la consulta, para que la paginación y
     * el total cuadren.
     */
    String LISTED = """
            from Trip t
            where t.visibility = com.unaibermudez.tripmap.trips.Trip.Visibility.PUBLIC
              and exists (select 1 from AppUser u where u.id = t.ownerId
                  and u.disabledAt is null and u.emailVerifiedAt is not null)""";

    String CARD = """
            select new com.unaibermudez.tripmap.trips.TripRepository$CardRow(t.id, t.ownerId, t.slug, t.title,
                t.description, t.kind, t.startDate, (select count(s) from Stop s where s.trip = t),
                (select coalesce(max(coalesce(s.dayEnd, s.dayStart)), 0) from Stop s where s.trip = t))
            """;

    /** Primero los viajes con fecha, del más reciente al más antiguo; el resto, por título. */
    String CARD_ORDER = " order by t.startDate desc nulls last, lower(t.title), t.id";

    @Query(value = CARD + LISTED + CARD_ORDER, countQuery = "select count(t) " + LISTED)
    Page<CardRow> findListed(Pageable pageable);

    @Query(value = CARD + LISTED + " and t.ownerId = :ownerId" + CARD_ORDER,
            countQuery = "select count(t) " + LISTED + " and t.ownerId = :ownerId")
    Page<CardRow> findListedByOwner(UUID ownerId, Pageable pageable);

    @Query(CARD + LISTED + " and t.id in :ids")
    List<CardRow> findListedByIds(java.util.Collection<UUID> ids);

    /** Las cifras de un viaje público con paradas, para las del perfil. */
    record TripFigures(long stops, int days) {
    }

    @Query("""
            select new com.unaibermudez.tripmap.trips.TripRepository$TripFigures(count(s),
                max(coalesce(s.dayEnd, s.dayStart)))
            from Stop s
            where s.trip.ownerId = :ownerId
              and s.trip.visibility = com.unaibermudez.tripmap.trips.Trip.Visibility.PUBLIC
            group by s.trip.id""")
    List<TripFigures> findPublicFigures(UUID ownerId);

    @Query("""
            select count(distinct s.country) from Stop s
            where s.trip.ownerId = :ownerId
              and s.trip.visibility = com.unaibermudez.tripmap.trips.Trip.Visibility.PUBLIC""")
    int countPublicCountries(UUID ownerId);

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
