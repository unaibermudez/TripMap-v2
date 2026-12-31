package com.unaibermudez.tripmap.platform;

import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/**
 * 409: la cuenta ha llegado a su límite. Es un conflicto con el estado de la
 * cuenta (reintentar sin borrar nada no sirve), no un 429, que dice «espera».
 */
public class QuotaExceededException extends ErrorResponseException {

    public static final URI TYPE = URI.create("urn:tripmap:problem:quota-exceeded");

    public QuotaExceededException(QuotaService.Resource resource, long limit) {
        this(resource.name().toLowerCase(java.util.Locale.ROOT), limit);
    }

    public QuotaExceededException(String resource, long limit) {
        super(HttpStatus.CONFLICT, problem(resource, limit), null);
    }

    private static ProblemDetail problem(String resource, long limit) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "Has llegado al límite de tu cuenta (" + limit + ").");
        problem.setType(TYPE);
        problem.setTitle("Cuota superada");
        problem.setProperty("resource", resource);
        problem.setProperty("limit", limit);
        return problem;
    }
}
