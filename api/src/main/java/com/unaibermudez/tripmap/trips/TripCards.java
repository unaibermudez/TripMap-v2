package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.PublicAuthors;
import com.unaibermudez.tripmap.identity.PublicAuthors.PublicAuthor;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.time.Duration;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.CacheControl;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Las tarjetas de las listas públicas (portada y perfil). Una página cuesta un número fijo de consultas:
 * las filas, las paradas de todas ellas y los autores de todas ellas.
 */
@Service
@Transactional(readOnly = true)
class TripCards {

    static final int MAX_SIZE = 100;
    /** Muy por encima de lo que habrá; evita que el desplazamiento se salga de un {@code int}. */
    static final int MAX_PAGE = 100_000;
    /** La misma que la del catálogo: publicar o despublicar se nota casi al momento. */
    static final CacheControl CACHE = CacheControl.maxAge(Duration.ofMinutes(1)).cachePublic();

    @Schema(name = "TripCard", description = "Un viaje público, con lo justo para su tarjeta y su punto en el mapa.")
    record TripCard(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String slug,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String description,
            @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Kind kind,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Fecha del día 1; los itinerarios no la llevan.") LocalDate startDate,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "El último día del viaje.") int days,
            @Schema(requiredMode = RequiredMode.REQUIRED) int stops,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String coverSrc,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) Integer coverWidth,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) Integer coverHeight,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Punto de interés de la foto, `x% y%`.") String coverFocus,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Nulo si el autor aún no ha elegido usuario.") String authorUsername,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Nulo a la vez que `authorUsername`.") String authorDisplayName,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "[lng, lat] de una parada del viaje: la de la portada o, sin fotos, la del medio. "
                            + "Nulo si no tiene paradas.") List<Double> point) {
    }

    @Schema(name = "PublicTripPage")
    record PublicTripPage(
            @Schema(requiredMode = RequiredMode.REQUIRED) List<TripCard> items,
            @Schema(requiredMode = RequiredMode.REQUIRED) int page,
            @Schema(requiredMode = RequiredMode.REQUIRED) int size,
            @Schema(requiredMode = RequiredMode.REQUIRED) long totalItems) {
    }

    private final TripRepository trips;
    private final PublicAuthors authors;

    TripCards(TripRepository trips, PublicAuthors authors) {
        this.trips = trips;
        this.authors = authors;
    }

    PublicTripPage listed(Trip.Kind kind, int page, int size) {
        return page(trips.findListed(kind == null ? EnumSet.allOf(Trip.Kind.class) : EnumSet.of(kind),
                PageRequest.of(page, size)), page, size);
    }

    PublicTripPage listedByOwner(UUID ownerId, int page, int size) {
        return page(trips.findListedByOwner(ownerId, PageRequest.of(page, size)), page, size);
    }

    /** Las de {@code ids} que se puedan enseñar, en ese orden. */
    List<TripCard> byIds(List<UUID> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        return cards(trips.findListedByIds(ids).stream()
                .sorted(java.util.Comparator.comparingInt(row -> ids.indexOf(row.id()))).toList());
    }

    private PublicTripPage page(Page<TripRepository.CardRow> rows, int page, int size) {
        return new PublicTripPage(cards(rows.getContent()), page, size, rows.getTotalElements());
    }

    private List<TripCard> cards(List<TripRepository.CardRow> rows) {
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<UUID, List<TripRepository.StopPhotos>> stops = trips
                .findStopPhotosByTripIds(rows.stream().map(TripRepository.CardRow::id).toList()).stream()
                .collect(Collectors.groupingBy(TripRepository.StopPhotos::tripId));
        Map<UUID, PublicAuthor> owners = authors.findByIds(
                rows.stream().map(TripRepository.CardRow::ownerId).distinct().toList());
        return rows.stream()
                .map(row -> card(row, stops.getOrDefault(row.id(), List.of()), owners.get(row.ownerId())))
                .toList();
    }

    private static TripCard card(TripRepository.CardRow row, List<TripRepository.StopPhotos> stops,
            PublicAuthor author) {
        CatalogService.Cover cover = CatalogService.coverOf(stops);
        return new TripCard(row.id(), row.slug(), row.title(), row.description(), row.kind(), row.startDate(),
                row.days(), (int) row.stopCount(),
                cover == null ? null : cover.src(), cover == null ? null : cover.width(),
                cover == null ? null : cover.height(), cover == null ? null : cover.focus(),
                author == null ? null : author.username(), author == null ? null : author.displayName(),
                point(stops, cover));
    }

    /**
     * Una parada de verdad y no una media, que puede caer en el mar o en la otra punta del mundo si el viaje
     * cruza el antimeridiano.
     */
    private static List<Double> point(List<TripRepository.StopPhotos> stops, CatalogService.Cover cover) {
        if (stops.isEmpty()) {
            return null;
        }
        TripRepository.StopPhotos stop = stops.stream()
                .filter(candidate -> cover != null
                        && candidate.photos().stream().anyMatch(photo -> photo.src().equals(cover.src())))
                .findFirst().orElse(stops.get(stops.size() / 2));
        return List.of(stop.point().getX(), stop.point().getY());
    }
}
