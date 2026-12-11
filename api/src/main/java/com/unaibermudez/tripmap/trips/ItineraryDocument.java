package com.unaibermudez.tripmap.trips;

import java.util.List;
import java.util.UUID;

/**
 * El itinerario como documento: capítulos con sus paradas anidadas, con la
 * misma forma que usa el cliente. Las coordenadas van como {@code [lng, lat]}.
 */
public record ItineraryDocument(List<ChapterDoc> chapters) {

    /** {@code id} es nulo cuando el documento es una entrada (el servidor lo asigna). */
    public record ChapterDoc(UUID id, String title, String subtitle, String color, List<StopDoc> stops) {
    }

    /** Las paradas llevan el tramo de llegada dentro; la primera del viaje no tiene. */
    public record StopDoc(
            UUID id,
            String slug,
            String name,
            String title,
            String country,
            List<Double> coords,
            int dayStart,
            Integer dayEnd,
            String body,
            Stop.TravelMode arrivalMode,
            List<List<Double>> arrivalVia,
            List<PhotoDoc> photos) {
    }

    /** Temporal hasta M5, cuando las fotos tengan su tabla. */
    public record PhotoDoc(String src, String caption, String date, int width, int height, String focus) {
    }
}
