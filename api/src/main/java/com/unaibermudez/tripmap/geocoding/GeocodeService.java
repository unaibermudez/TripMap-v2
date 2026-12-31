package com.unaibermudez.tripmap.geocoding;

import com.unaibermudez.tripmap.geocoding.nominatim.GeocodeCache;
import com.unaibermudez.tripmap.geocoding.nominatim.NominatimClient;
import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.platform.RateLimitProperties;
import com.unaibermudez.tripmap.platform.RateLimiter;
import java.net.URI;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Service;
import org.springframework.web.ErrorResponseException;

/** La búsqueda de lugares, con sus límites por cuenta: los mismos para la web y para un asistente. */
@Service
public class GeocodeService {

    static final int MIN_QUERY = 2;
    static final int MAX_QUERY = 200;
    static final int DEFAULT_LIMIT = 5;
    static final int MAX_LIMIT = 10;
    private static final URI INVALID_REQUEST = URI.create("urn:tripmap:problem:invalid-request");

    private final ConcurrentHashMap<String, CompletableFuture<List<GeocodeResult>>> inFlight =
            new ConcurrentHashMap<>();
    private final GeocodeCache cache;
    private final NominatimClient nominatim;
    private final RateLimiter limiter;
    private final RateLimitProperties rateLimits;

    GeocodeService(GeocodeCache cache, NominatimClient nominatim, RateLimiter limiter,
            RateLimitProperties rateLimits) {
        this.cache = cache;
        this.nominatim = nominatim;
        this.limiter = limiter;
        this.rateLimits = rateLimits;
    }

    List<GeocodeResult> search(String rawQuery, Integer rawLimit) {
        limiter.check("geocode", CurrentUser.id().toString(), rateLimits.geocode());
        return find(rawQuery, rawLimit);
    }

    /** Con un tope diario además: la política de Nominatim no quiere búsquedas masivas, y un asistente las haría. */
    public List<GeocodeResult> searchForAssistant(String query) {
        String account = CurrentUser.id().toString();
        limiter.check("geocode", account, rateLimits.geocode());
        limiter.check("mcp-geocode-day", account, rateLimits.mcpGeocodeDay());
        return find(query, null);
    }

    /** La caché no pasa por el límite hacia Nominatim; solo lo hace la consulta que falla en ella. */
    private List<GeocodeResult> find(String rawQuery, Integer rawLimit) {
        String query = rawQuery == null ? "" : rawQuery.strip();
        if (query.length() < MIN_QUERY || query.length() > MAX_QUERY) {
            throw invalid("/q", "size", "Debe tener entre " + MIN_QUERY + " y " + MAX_QUERY + " caracteres.");
        }
        int limit = rawLimit == null ? DEFAULT_LIMIT : rawLimit;
        if (limit < 1 || limit > MAX_LIMIT) {
            throw invalid("/limit", "range", "Debe estar entre 1 y " + MAX_LIMIT + ".");
        }
        String key = query.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        List<GeocodeResult> all = lookup(key);
        return all.size() > limit ? all.subList(0, limit) : all;
    }

    /**
     * Caché primero; si falla, una sola petición a Nominatim por clave aunque lleguen varias iguales a
     * la vez (las demás esperan el resultado de la primera). Siempre se pide y guarda el máximo.
     */
    private List<GeocodeResult> lookup(String key) {
        CompletableFuture<List<GeocodeResult>> mine = new CompletableFuture<>();
        CompletableFuture<List<GeocodeResult>> running = inFlight.putIfAbsent(key, mine);
        if (running != null) {
            try {
                return running.join();
            } catch (CompletionException e) {
                if (e.getCause() instanceof RuntimeException cause) {
                    throw cause;
                }
                throw e;
            }
        }
        try {
            List<GeocodeResult> results = cache.find(key).orElseGet(() -> {
                List<GeocodeResult> fetched = nominatim.search(key, MAX_LIMIT);
                cache.put(key, fetched);
                return fetched;
            });
            mine.complete(results);
            return results;
        } catch (RuntimeException e) {
            mine.completeExceptionally(e);
            throw e;
        } finally {
            inFlight.remove(key);
        }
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
