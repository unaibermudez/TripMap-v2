package com.unaibermudez.tripmap.trips;

import java.util.Collection;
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

    /** Cuenta también la papelera: el slug sigue siendo del viaje hasta que se borra del todo. */
    @Query(value = "SELECT EXISTS (SELECT 1 FROM trip WHERE slug = :slug)", nativeQuery = true)
    boolean existsBySlug(String slug);

    /** Si la semilla de ese slug ya pasó a otra cuenta (changelog 15.8b). */
    @Query(value = "SELECT EXISTS (SELECT 1 FROM seed_handover WHERE slug = :slug)", nativeQuery = true)
    boolean isSeedHandedOver(String slug);

    /** Todos los de una persona, también los de la papelera, para la exportación. */
    @Query(value = "SELECT * FROM trip WHERE owner_id = :ownerId ORDER BY created_at", nativeQuery = true)
    List<Trip> findOwnedWithTrash(UUID ownerId);

    @Query(value = "SELECT * FROM trip WHERE id IN (:ids)", nativeQuery = true)
    List<Trip> findAllWithTrash(Collection<UUID> ids);

    @Query(value = "SELECT * FROM trip WHERE id = :id AND deleted_at IS NOT NULL", nativeQuery = true)
    Optional<Trip> findInTrash(UUID id);

    Page<Trip> findByVisibilityNot(Trip.Visibility visibility, Pageable pageable);

    Page<Trip> findByWithdrawnAtIsNotNull(Pageable pageable);

    /**
     * Lo pasa a privado, lo quita del catálogo y lo marca como retirado. Sube la versión: un editor abierto con la
     * anterior, o quien lo estuviera publicando a la vez, recibe un 412. Devuelve 0 si ya estaba retirado o no existe.
     */
    @Modifying
    @Query(value = """
            UPDATE trip SET visibility = 'PRIVATE', featured = false, withdrawn_at = coalesce(withdrawn_at, now()),
                version = version + 1, updated_at = now()
            WHERE id = :id AND deleted_at IS NULL
              AND (withdrawn_at IS NULL OR visibility <> 'PRIVATE' OR featured)""", nativeQuery = true)
    int withdraw(UUID id);

    /** Quita la marca y nada más: no sube la versión, para no hacer fallar lo que su dueño esté guardando. */
    @Modifying
    @Query(value = "UPDATE trip SET withdrawn_at = NULL WHERE id = :id AND deleted_at IS NULL", nativeQuery = true)
    int allowPublishing(UUID id);

    /** Bloquea el viaje hasta el final de la transacción y lee la marca ya bloqueado, no la que se cargó antes. */
    @Query(value = "SELECT withdrawn_at IS NOT NULL FROM trip WHERE id = :id FOR UPDATE", nativeQuery = true)
    Optional<Boolean> lockAndCheckWithdrawn(UUID id);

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

    /**
     * Los viajes con esa foto en alguna parada, también los de la papelera. Va en cada petición a {@code /media}:
     * usa {@code stop_photos_idx}.
     */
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
    List<CardRow> findListedByIds(Collection<UUID> ids);

    /** Las cifras de un viaje público con paradas, para las del perfil. */
    record TripFigures(long stops, int days) {
    }

    @Query("""
            select new com.unaibermudez.tripmap.trips.TripRepository$TripFigures(count(s),
                max(coalesce(s.dayEnd, s.dayStart)))
            from Stop s
            where s.trip.ownerId = :ownerId
              and s.trip.visibility = com.unaibermudez.tripmap.trips.Trip.Visibility.PUBLIC
              and s.trip.deletedAt is null
            group by s.trip.id""")
    List<TripFigures> findPublicFigures(UUID ownerId);

    @Query("""
            select count(distinct s.country) from Stop s
            where s.trip.ownerId = :ownerId
              and s.trip.visibility = com.unaibermudez.tripmap.trips.Trip.Visibility.PUBLIC
              and s.trip.deletedAt is null""")
    int countPublicCountries(UUID ownerId);

    /** Lo mínimo de las paradas de varios viajes para la portada y el trazo: sin relato ni el resto. */
    record StopPhotos(UUID tripId, int position, org.locationtech.jts.geom.Point point,
            List<ItineraryDocument.PhotoDoc> photos) {
    }

    /** Con {@code s.tripId} y no {@code s.trip.id}, que no encuentra los de la papelera. */
    @Query("""
            select new com.unaibermudez.tripmap.trips.TripRepository$StopPhotos(s.tripId, s.position, s.point, s.photos)
            from Stop s where s.tripId in :tripIds order by s.tripId, s.position""")
    List<StopPhotos> findStopPhotosByTripIds(Collection<UUID> tripIds);

    /**
     * Los slugs que son {@code base} o {@code base-<algo>}, para calcular el siguiente libre de una vez,
     * incluidos los de la papelera, que siguen ocupados.
     * {@code base} solo lleva minúsculas, números y guiones, así que no necesita escapar el LIKE.
     */
    @Query(value = "SELECT slug FROM trip WHERE slug = :base OR slug LIKE :base || '-%'", nativeQuery = true)
    List<String> findSlugsFrom(String base);
}
