package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.PublicAuthors;
import com.unaibermudez.tripmap.identity.PublicAuthors.PublicAuthor;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** El perfil público. Todo sale de viajes públicos: de lo privado o por enlace no se puede deducir nada. */
@Service
@Transactional(readOnly = true)
class PublicProfileService {

    @Schema(name = "ProfileStats", description = "Cifras de los viajes públicos, hechos e itinerarios.")
    record ProfileStats(
            @Schema(requiredMode = RequiredMode.REQUIRED) long trips,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Países distintos.") int countries,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "La suma de los días de cada viaje.")
            int days,
            @Schema(requiredMode = RequiredMode.REQUIRED) long stops) {
    }

    @Schema(name = "PublicProfile")
    record PublicProfile(
            @Schema(requiredMode = RequiredMode.REQUIRED) String username,
            @Schema(requiredMode = RequiredMode.REQUIRED) String displayName,
            @Schema(requiredMode = RequiredMode.REQUIRED) ProfileStats stats,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Los que ha elegido, en su orden; como mucho dos. Vacía si no hay.")
            List<TripCards.TripCard> highlights,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Todos sus viajes públicos, también los destacados.")
            TripCards.PublicTripPage trips) {
    }

    private final PublicAuthors authors;
    private final TripRepository repository;
    private final TripCards cards;
    private final ProfileHighlights highlights;

    PublicProfileService(PublicAuthors authors, TripRepository repository, TripCards cards,
            ProfileHighlights highlights) {
        this.authors = authors;
        this.repository = repository;
        this.cards = cards;
        this.highlights = highlights;
    }

    Optional<PublicProfile> find(String username, int page, int size) {
        return authors.findByUsername(username).map(author -> profile(author, page, size));
    }

    private PublicProfile profile(PublicAuthor author, int page, int size) {
        TripCards.PublicTripPage trips = cards.listedByOwner(author.userId(), page, size);
        List<TripRepository.TripFigures> figures = repository.findPublicFigures(author.userId());
        ProfileStats stats = new ProfileStats(trips.totalItems(), repository.countPublicCountries(author.userId()),
                figures.stream().mapToInt(TripRepository.TripFigures::days).sum(),
                figures.stream().mapToLong(TripRepository.TripFigures::stops).sum());
        return new PublicProfile(author.username(), author.displayName(), stats,
                cards.byIds(highlights.visible(author.userId())), trips);
    }
}
