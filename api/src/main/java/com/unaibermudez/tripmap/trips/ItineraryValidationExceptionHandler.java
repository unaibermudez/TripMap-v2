package com.unaibermudez.tripmap.trips;

import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Traduce {@link ItineraryValidationException} a un ProblemDetail 422 con la lista de errores. */
@RestControllerAdvice
class ItineraryValidationExceptionHandler {

    static final URI TYPE = URI.create("urn:tripmap:problem:invalid-itinerary");

    @ExceptionHandler(ItineraryValidationException.class)
    ProblemDetail handle(ItineraryValidationException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.UNPROCESSABLE_CONTENT, "El itinerario no cumple las reglas del servidor.");
        problem.setType(TYPE);
        problem.setTitle("Itinerario no válido");
        problem.setProperty("errors", exception.getViolations());
        return problem;
    }
}
