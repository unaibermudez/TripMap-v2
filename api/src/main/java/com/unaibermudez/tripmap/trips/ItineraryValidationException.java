package com.unaibermudez.tripmap.trips;

import java.util.List;

/** El itinerario incumple una o varias reglas; lleva todas, no solo la primera. */
public class ItineraryValidationException extends RuntimeException {

    private final transient List<ItineraryViolation> violations;

    public ItineraryValidationException(List<ItineraryViolation> violations) {
        super("El itinerario incumple " + violations.size() + " regla(s).");
        this.violations = List.copyOf(violations);
    }

    public List<ItineraryViolation> getViolations() {
        return violations;
    }
}
