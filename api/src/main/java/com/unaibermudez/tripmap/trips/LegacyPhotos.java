package com.unaibermudez.tripmap.trips;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Las fotos de Islandia que aún apuntan a la carpeta pública de la SPA
 * ({@code /photos/islandia/...}), de antes de que hubiera almacén de fotos. Las
 * migra {@code media} (slice 5.6); aquí solo se encuentran y se reescriben.
 */
@Service
public class LegacyPhotos {

    public static final String SLUG = "islandia-2026";

    /** Estricto a propósito: es lo único que se resuelve contra los ficheros estáticos. */
    private static final Pattern LEGACY_SRC = Pattern.compile("^/photos/islandia/[a-z0-9-]+\\.jpg$");

    /** {@code srcs} sin repetidos y en el orden del itinerario. */
    public record LegacyTrip(UUID tripId, UUID ownerId, List<String> srcs) {
    }

    private final TripRepository trips;
    private final EntityManager entityManager;

    LegacyPhotos(TripRepository trips, EntityManager entityManager) {
        this.trips = trips;
        this.entityManager = entityManager;
    }

    public static boolean isLegacy(String src) {
        return src != null && LEGACY_SRC.matcher(src).matches();
    }

    /** Vacío si el viaje no existe. */
    @Transactional(readOnly = true)
    public Optional<LegacyTrip> find() {
        return trips.findBySlug(SLUG).map(trip -> {
            LinkedHashSet<String> srcs = new LinkedHashSet<>();
            for (Chapter chapter : trip.getChapters()) {
                for (Stop stop : chapter.getStops()) {
                    stop.getPhotos().stream().map(ItineraryDocument.PhotoDoc::src).filter(LegacyPhotos::isLegacy)
                            .forEach(srcs::add);
                }
            }
            return new LegacyTrip(trip.getId(), trip.getOwnerId(), List.copyOf(srcs));
        });
    }

    /**
     * Cambia {@code oldSrc} por {@code newSrc} y sus medidas, conservando pie,
     * fecha, encuadre y orden, y sube la versión del viaje. Bloquea el viaje
     * hasta el final de la transacción de quien llama, así que dos arranques a
     * la vez no reescriben la misma foto dos veces. Devuelve {@code false} si
     * la foto ya no está (otro la migró o se quitó del itinerario).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean replace(UUID tripId, String oldSrc, String newSrc, int width, int height) {
        Trip trip = entityManager.find(Trip.class, tripId, LockModeType.PESSIMISTIC_WRITE);
        if (trip == null) {
            return false;
        }
        boolean replaced = false;
        for (Chapter chapter : trip.getChapters()) {
            for (Stop stop : chapter.getStops()) {
                List<ItineraryDocument.PhotoDoc> photos = new ArrayList<>(stop.getPhotos());
                boolean changed = false;
                for (int i = 0; i < photos.size(); i++) {
                    ItineraryDocument.PhotoDoc photo = photos.get(i);
                    if (oldSrc.equals(photo.src())) {
                        photos.set(i, new ItineraryDocument.PhotoDoc(newSrc, photo.caption(), photo.date(), width,
                                height, photo.focus()));
                        changed = true;
                    }
                }
                if (changed) {
                    // Una lista nueva, para que Hibernate vea el cambio en la columna jsonb.
                    stop.setPhotos(photos);
                    replaced = true;
                }
            }
        }
        if (replaced) {
            trip.touch();
            trips.saveAndFlush(trip);
        }
        return replaced;
    }
}
