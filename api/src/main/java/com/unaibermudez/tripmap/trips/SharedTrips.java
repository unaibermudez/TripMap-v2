package com.unaibermudez.tripmap.trips;

import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Lo que el módulo {@code sharing} necesita de un viaje, sin saltarse
 * {@link TripAccessPolicy}: quién puede gestionar sus enlaces y qué se enseña a
 * quien llega con uno. Un viaje privado no se enseña ni con un enlace válido.
 */
@Service
@Transactional(readOnly = true)
public class SharedTrips {

    private final TripAccessPolicy policy;
    private final PublicTripService service;
    private final TripRepository trips;

    SharedTrips(TripAccessPolicy policy, PublicTripService service, TripRepository trips) {
        this.policy = policy;
        this.service = service;
        this.trips = trips;
    }

    /** 404 si quien pregunta no puede ni leer el viaje y 403 si solo lo lee. */
    public void requireEditable(UUID tripId) {
        policy.requireEditable(tripId);
    }

    /** 404 o 403 como {@link #requireEditable}, y 403 si hace falta el email verificado y no lo está. */
    public void requirePhotoUpload(UUID tripId) {
        policy.requirePhotoUpload(tripId);
    }

    public Optional<TripView> findView(UUID tripId) {
        return findShared(tripId).map(service::view);
    }

    public Optional<GeometryView> findGeometry(UUID tripId) {
        return findShared(tripId).map(service::geometry);
    }

    private Optional<Trip> findShared(UUID tripId) {
        return trips.findById(tripId).filter(trip -> trip.getVisibility() != Trip.Visibility.PRIVATE);
    }
}
