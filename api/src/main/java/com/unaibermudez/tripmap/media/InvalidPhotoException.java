package com.unaibermudez.tripmap.media;

import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/** 422: el fichero no es una foto que se pueda procesar. */
class InvalidPhotoException extends ErrorResponseException {

    InvalidPhotoException(String detail) {
        super(HttpStatus.UNPROCESSABLE_CONTENT, problem(detail), null);
    }

    private static ProblemDetail problem(String detail) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.UNPROCESSABLE_CONTENT, detail);
        problem.setType(URI.create("urn:tripmap:problem:invalid-photo"));
        problem.setTitle("Foto no válida");
        return problem;
    }
}
