package com.unaibermudez.tripmap.platform;

import java.net.URI;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.ErrorResponseException;

/** 429 con {@code Retry-After} en segundos. */
public class RateLimitedException extends ErrorResponseException {

    public static final URI TYPE = URI.create("urn:tripmap:problem:rate-limited");

    private final long retryAfterSeconds;

    public RateLimitedException(long retryAfterSeconds) {
        super(HttpStatus.TOO_MANY_REQUESTS, problem(), null);
        this.retryAfterSeconds = retryAfterSeconds;
    }

    static ProblemDetail problem() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.TOO_MANY_REQUESTS,
                "Demasiadas peticiones. Espera un poco antes de reintentar.");
        problem.setType(TYPE);
        problem.setTitle("Demasiadas peticiones");
        return problem;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }

    @Override
    public HttpHeaders getHeaders() {
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.RETRY_AFTER, Long.toString(retryAfterSeconds));
        return headers;
    }
}
