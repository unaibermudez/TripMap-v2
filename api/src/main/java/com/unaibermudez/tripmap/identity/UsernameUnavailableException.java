package com.unaibermudez.tripmap.identity;

import java.net.URI;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/**
 * 409: el username está bien escrito pero la cuenta no puede quedárselo. El {@code type} dice por qué y
 * {@code errors} lo repite con la forma de los errores de validación, para que la web lo pinte en su campo.
 */
class UsernameUnavailableException extends ErrorResponseException {

    static final URI RESERVED = URI.create("urn:tripmap:problem:username-reserved");
    static final URI TAKEN = URI.create("urn:tripmap:problem:username-taken");
    static final URI LIMIT = URI.create("urn:tripmap:problem:username-limit");

    private UsernameUnavailableException(URI type, String code, String message) {
        super(HttpStatus.CONFLICT, problem(type, code, message), null);
    }

    static UsernameUnavailableException reserved() {
        return new UsernameUnavailableException(RESERVED, "reserved", "Ese nombre de usuario está reservado.");
    }

    /** El mismo error si lo usa otra cuenta, si lo usó antes o si está apartado: no se distingue. */
    static UsernameUnavailableException taken() {
        return new UsernameUnavailableException(TAKEN, "taken", "Ese nombre de usuario ya está ocupado.");
    }

    static UsernameUnavailableException limitReached(int max) {
        return new UsernameUnavailableException(LIMIT, "limit", "Ya has cambiado de nombre de usuario " + max
                + " veces. Puedes volver a uno de los que ya has usado.");
    }

    private static ProblemDetail problem(URI type, String code, String message) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, message);
        problem.setType(type);
        problem.setTitle("Nombre de usuario no disponible");
        problem.setProperty("errors", List.of(Map.of("pointer", "/username", "code", code, "message", message)));
        return problem;
    }
}
