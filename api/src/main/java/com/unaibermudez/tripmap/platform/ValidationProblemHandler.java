package com.unaibermudez.tripmap.platform;

import java.net.URI;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.FieldError;
import org.springframework.validation.ObjectError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

/**
 * Los errores de MVC como ProblemDetail (sustituye al manejador por defecto
 * de Spring Boot). Los de Bean Validation llevan un JSON Pointer por regla
 * incumplida, con la misma forma que los del itinerario.
 */
@RestControllerAdvice
class ValidationProblemHandler extends ResponseEntityExceptionHandler {

    static final URI TYPE = URI.create("urn:tripmap:problem:invalid-request");

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException exception,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        ProblemDetail problem = exception.getBody();
        problem.setType(TYPE);
        problem.setTitle("Petición no válida");
        problem.setDetail("La petición no cumple las reglas de validación.");
        List<Violation> errors = Stream.concat(
                        exception.getFieldErrors().stream().map(ValidationProblemHandler::violation),
                        exception.getGlobalErrors().stream().map(ValidationProblemHandler::violation))
                .toList();
        problem.setProperty("errors", errors);
        return handleExceptionInternal(exception, problem, headers, status, request);
    }

    private static Violation violation(ObjectError error) {
        String pointer = error instanceof FieldError field ? pointer(field.getField()) : "";
        return new Violation(pointer, code(error.getCode()), error.getDefaultMessage());
    }

    /** {@code stops[2].name} pasa a {@code /stops/2/name}. */
    static String pointer(String field) {
        return "/" + field.replace("[", ".").replace("]", "").replace('.', '/');
    }

    /** {@code NotBlank} pasa a {@code not-blank}. */
    static String code(String constraint) {
        return constraint == null ? "invalid"
                : constraint.replaceAll("([a-z0-9])([A-Z])", "$1-$2").toLowerCase(Locale.ROOT);
    }

    record Violation(String pointer, String code, String message) {
    }
}
