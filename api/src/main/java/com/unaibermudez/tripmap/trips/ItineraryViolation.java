package com.unaibermudez.tripmap.trips;

/**
 * Una regla incumplida del itinerario. {@code pointer} es un JSON Pointer
 * (RFC 6901) al campo dentro del documento y {@code code} un identificador
 * estable en kebab-case, pensado para que el cliente decida qué pintar.
 */
public record ItineraryViolation(String pointer, String code, String message) {
}
