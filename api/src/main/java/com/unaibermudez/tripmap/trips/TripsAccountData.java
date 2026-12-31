package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.AccountDataContributor;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Los viajes de una persona, con su itinerario y los de la papelera incluidos, para la exportación de su cuenta. */
@Component
class TripsAccountData implements AccountDataContributor {

    /**
     * {@code deletedAt}: desde cuándo está en la papelera; nulo si no está. {@code backup}: la versión anterior a lo
     * que cambió un asistente; nula si no hay.
     */
    record ExportedTrip(TripService.TripDetails trip, ItineraryDocument itinerary, Instant deletedAt,
            TripBackups.Backup backup) {
    }

    private final TripRepository trips;
    private final TripBackups backups;

    TripsAccountData(TripRepository trips, TripBackups backups) {
        this.trips = trips;
        this.backups = backups;
    }

    @Override
    public String section() {
        return "trips";
    }

    @Override
    @Transactional(readOnly = true)
    public Object export(UUID userId) {
        List<ExportedTrip> out = trips.findOwnedWithTrash(userId).stream()
                .map(trip -> new ExportedTrip(TripService.TripDetails.of(trip, !trip.isTrashed()),
                        ItineraryDocument.of(trip), trip.getDeletedAt(),
                        backups.find(trip.getId()).orElse(null)))
                .toList();
        return out;
    }
}
