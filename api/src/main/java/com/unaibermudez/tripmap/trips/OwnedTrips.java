package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.CurrentUser;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Los viajes de la propia cuenta, para el módulo {@code mcp}. Es su única entrada a {@code trips}, y
 * todo lo que recibe el id de un viaje pasa por {@link TripAccessPolicy#requireOwned}.
 */
@Service
public class OwnedTrips {

    private static final int PAGE_SIZE = 20;

    public record Entry(UUID id, String title, LocalDate startDate, Integer days, Trip.Visibility visibility) {
    }

    public record Listing(List<Entry> trips, int page, int totalPages, long totalTrips) {
    }

    /** {@code version}, la misma del {@code ETag}. */
    public record Details(UUID id, String title, String description, LocalDate startDate, Trip.Visibility visibility,
            long version, ItineraryDocument itinerary) {
    }

    private final TripRepository trips;
    private final TripAccessPolicy policy;

    OwnedTrips(TripRepository trips, TripAccessPolicy policy) {
        this.trips = trips;
        this.policy = policy;
    }

    @Transactional(readOnly = true)
    public Listing list(int page) {
        Page<TripRepository.TripRow> rows =
                trips.findSummariesByOwner(CurrentUser.id(), PageRequest.of(page, PAGE_SIZE));
        return new Listing(rows.map(row -> new Entry(row.id(), row.title(), row.startDate(), row.days(),
                row.visibility())).getContent(), page, rows.getTotalPages(), rows.getTotalElements());
    }

    @Transactional(readOnly = true)
    public Details get(UUID tripId) {
        Trip trip = policy.requireOwned(tripId);
        return new Details(trip.getId(), trip.getTitle(), trip.getDescription(), trip.getStartDate(),
                trip.getVisibility(), trip.getVersion(), ItineraryDocument.of(trip));
    }
}
