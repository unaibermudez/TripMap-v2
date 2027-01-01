package com.unaibermudez.tripmap.trips;

import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/** 403 al publicar un viaje que ha retirado un administrador. El texto lo leen la persona y su asistente. */
class TripWithdrawnException extends ErrorResponseException {

    static final URI TYPE = URI.create("urn:tripmap:problem:trip-withdrawn");

    TripWithdrawnException() {
        super(HttpStatus.FORBIDDEN, problem(), null);
    }

    private static ProblemDetail problem() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN,
                "Un administrador ha retirado este viaje y no se puede publicar. Puedes seguir editándolo.");
        problem.setType(TYPE);
        problem.setTitle("Viaje retirado");
        return problem;
    }
}
