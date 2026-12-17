package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.AccountDataContributor;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Los viajes de una persona, con su itinerario, para la exportación de su cuenta. */
@Component
class TripsAccountData implements AccountDataContributor {

    record ExportedTrip(TripService.TripDetails trip, ItineraryDocument itinerary) {
    }

    private final TripRepository trips;

    TripsAccountData(TripRepository trips) {
        this.trips = trips;
    }

    @Override
    public String section() {
        return "trips";
    }

    @Override
    @Transactional(readOnly = true)
    public Object export(UUID userId) {
        List<ExportedTrip> out = trips.findByOwnerIdOrderByCreatedAtAsc(userId).stream()
                .map(trip -> new ExportedTrip(TripService.TripDetails.of(trip, true), ItineraryDocument.of(trip)))
                .toList();
        return out;
    }
}
