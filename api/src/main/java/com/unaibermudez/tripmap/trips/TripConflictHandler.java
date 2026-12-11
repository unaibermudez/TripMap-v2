package com.unaibermudez.tripmap.trips;

import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * Otra petición cambió el viaje entre la comprobación de {@code If-Match} y
 * el guardado: el {@code UPDATE} con la versión no encontró la fila y la
 * respuesta es la misma que con una versión vieja.
 */
@RestControllerAdvice(assignableTypes = {TripController.class, ItineraryController.class})
class TripConflictHandler {

    @ExceptionHandler(OptimisticLockingFailureException.class)
    ProblemDetail concurrentChange() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.PRECONDITION_FAILED,
                "El viaje ha cambiado desde que lo leíste");
    }
}
