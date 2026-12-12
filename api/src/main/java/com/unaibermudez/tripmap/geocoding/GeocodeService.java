package com.unaibermudez.tripmap.geocoding;

import com.unaibermudez.tripmap.geocoding.nominatim.GeocodeCache;
import com.unaibermudez.tripmap.geocoding.nominatim.NominatimClient;
import java.net.URI;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Service;
import org.springframework.web.ErrorResponseException;

@Service
class GeocodeService {

    static final int MIN_QUERY = 2;
    static final int MAX_QUERY = 200;
    static final int DEFAULT_LIMIT = 5;
    static final int MAX_LIMIT = 10;
    private static final URI INVALID_REQUEST = URI.create("urn:tripmap:problem:invalid-request");

    private final GeocodeCache cache;
    private final NominatimClient nominatim;

    GeocodeService(GeocodeCache cache, NominatimClient nominatim) {
        this.cache = cache;
        this.nominatim = nominatim;
    }

    /** La caché no pasa por el límite hacia Nominatim; solo lo hace la consulta que falla en ella. */
    List<GeocodeResult> search(String rawQuery, Integer rawLimit) {
        String query = rawQuery == null ? "" : rawQuery.strip();
        if (query.length() < MIN_QUERY || query.length() > MAX_QUERY) {
            throw invalid("/q", "size", "Debe tener entre " + MIN_QUERY + " y " + MAX_QUERY + " caracteres.");
        }
        int limit = rawLimit == null ? DEFAULT_LIMIT : rawLimit;
        if (limit < 1 || limit > MAX_LIMIT) {
            throw invalid("/limit", "range", "Debe estar entre 1 y " + MAX_LIMIT + ".");
        }
        String key = query.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        return cache.find(key, limit).orElseGet(() -> {
            List<GeocodeResult> results = nominatim.search(key, limit);
            cache.put(key, limit, results);
            return results;
        });
    }

    private static ErrorResponseException invalid(String pointer, String code, String message) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
                "La petición no cumple las reglas de validación.");
        problem.setType(INVALID_REQUEST);
        problem.setTitle("Petición no válida");
        problem.setProperty("errors", List.of(Map.of("pointer", pointer, "code", code, "message", message)));
        return new ErrorResponseException(HttpStatus.BAD_REQUEST, problem, null);
    }
}
