package com.unaibermudez.tripmap.geocoding;

import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/**
 * 503: Nominatim no contesta, falla, nos limita o la cola de turnos hacia él
 * está llena. Nunca lleva nada de lo que respondió.
 */
public class GeocodingUnavailableException extends ErrorResponseException {

    public static final URI TYPE = URI.create("urn:tripmap:problem:geocoding-unavailable");

    public GeocodingUnavailableException() {
        super(HttpStatus.SERVICE_UNAVAILABLE, problem(), null);
    }

    private static ProblemDetail problem() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "El buscador de lugares no está disponible ahora. Inténtalo de nuevo en unos segundos.");
        problem.setType(TYPE);
        problem.setTitle("Geocodificación no disponible");
        return problem;
    }
}
