package com.unaibermudez.tripmap.geocoding.nominatim;

import com.unaibermudez.tripmap.geocoding.GeocodeResult;
import com.unaibermudez.tripmap.geocoding.GeocodingProperties;
import com.unaibermudez.tripmap.geocoding.ReversePlace;
import com.unaibermudez.tripmap.geocoding.GeocodingUnavailableException;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Cliente de {@code /search} y {@code /reverse} de Nominatim. Cualquier fallo (red, timeout,
 * 4xx, 5xx, 429, cuerpo ilegible) sale como {@link GeocodingUnavailableException}
 * sin propagar lo que contestó.
 */
@Component
public class NominatimClient {

    private static final Logger log = LoggerFactory.getLogger(NominatimClient.class);
    private static final Pattern COUNTRY = Pattern.compile("[A-Z]{2}");

    static final Duration REVERSE_MAX_WAIT = Duration.ofMinutes(10);
    /** De más a menos útil como nombre de parada. */
    private static final List<String> PLACE_FIELDS = List.of("city", "town", "village", "municipality", "hamlet",
            "suburb", "city_district", "county", "state");

    private final RestClient client;
    private final UpstreamThrottle throttle;
    private final JsonMapper json;

    NominatimClient(GeocodingProperties properties, UpstreamThrottle throttle, JsonMapper json) {
        // HTTP/1.1: Nominatim no necesita más y evita el intento de h2c en claro.
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(properties.timeout()).build());
        factory.setReadTimeout(properties.timeout());
        this.client = RestClient.builder().requestFactory(factory).baseUrl(properties.baseUrl())
                .defaultHeader(HttpHeaders.USER_AGENT, properties.userAgent())
                .defaultHeader(HttpHeaders.ACCEPT_LANGUAGE, "es")
                .build();
        this.throttle = throttle;
        this.json = json;
    }

    /** Busca {@code query} y devuelve hasta {@code limit} lugares; la lista puede estar vacía. */
    public List<GeocodeResult> search(String query, int limit) {
        throttle.acquire();
        String body;
        try {
            body = client.get()
                    .uri(uri -> uri.path("/search").queryParam("format", "jsonv2").queryParam("addressdetails", 1)
                            .queryParam("limit", limit).queryParam("q", "{q}").build(query))
                    .retrieve().body(String.class);
        } catch (RestClientException e) {
            log.warn("Nominatim no disponible: {}", e.getClass().getSimpleName());
            throw new GeocodingUnavailableException();
        }
        return parse(body);
    }

    /**
     * Geocodificación inversa de un punto: nombre corto del lugar y país, o vacío si Nominatim no
     * conoce nada ahí (el mar). Espera su turno hasta {@link #REVERSE_MAX_WAIT}: es trabajo de fondo.
     */
    public Optional<ReversePlace> reverse(double lat, double lng) {
        throttle.acquire(REVERSE_MAX_WAIT);
        String body;
        try {
            body = client.get()
                    .uri(uri -> uri.path("/reverse").queryParam("format", "jsonv2").queryParam("addressdetails", 1)
                            .queryParam("zoom", 14).queryParam("lat", lat).queryParam("lon", lng).build())
                    .retrieve().body(String.class);
        } catch (RestClientException e) {
            log.warn("Nominatim no disponible: {}", e.getClass().getSimpleName());
            throw new GeocodingUnavailableException();
        }
        JsonNode root;
        try {
            root = json.readTree(body);
        } catch (JacksonException | IllegalArgumentException e) {
            log.warn("Nominatim devolvió un cuerpo ilegible");
            throw new GeocodingUnavailableException();
        }
        if (root == null || !root.isObject()) {
            log.warn("Nominatim devolvió algo que no es un objeto");
            throw new GeocodingUnavailableException();
        }
        // Sin lugar contesta 200 con {"error": "Unable to geocode"}.
        if (root.has("error")) {
            return Optional.empty();
        }
        JsonNode address = root.path("address");
        String name = "";
        for (String field : PLACE_FIELDS) {
            name = address.path(field).asString("").strip();
            if (!name.isEmpty()) {
                break;
            }
        }
        if (name.isEmpty()) {
            name = root.path("name").asString("").strip();
        }
        if (name.isEmpty()) {
            name = root.path("display_name").asString("").split(",", 2)[0].strip();
        }
        if (name.isEmpty()) {
            return Optional.empty();
        }
        String country = address.path("country_code").asString("").toUpperCase(Locale.ROOT);
        return Optional.of(new ReversePlace(name, COUNTRY.matcher(country).matches() ? country : null));
    }

    private List<GeocodeResult> parse(String body) {
        JsonNode root;
        try {
            root = json.readTree(body);
        } catch (JacksonException | IllegalArgumentException e) {
            log.warn("Nominatim devolvió un cuerpo ilegible");
            throw new GeocodingUnavailableException();
        }
        if (root == null || !root.isArray()) {
            log.warn("Nominatim devolvió algo que no es una lista");
            throw new GeocodingUnavailableException();
        }
        List<GeocodeResult> results = new ArrayList<>();
        for (JsonNode place : root) {
            GeocodeResult result = map(place);
            if (result != null) {
                results.add(result);
            }
        }
        return results;
    }

    private static GeocodeResult map(JsonNode place) {
        Double lat = number(place.path("lat"));
        Double lon = number(place.path("lon"));
        String displayName = place.path("display_name").asString("").strip();
        if (lat == null || lon == null || lat < -90 || lat > 90 || lon < -180 || lon > 180 || displayName.isEmpty()) {
            return null;
        }
        String name = place.path("name").asString("").strip();
        if (name.isEmpty()) {
            name = displayName.split(",", 2)[0].strip();
        }
        String country = place.path("address").path("country_code").asString("").toUpperCase(Locale.ROOT);
        return new GeocodeResult(name, displayName, COUNTRY.matcher(country).matches() ? country : null,
                List.of(lon, lat));
    }

    /** Nominatim manda las coordenadas como cadena. */
    private static Double number(JsonNode node) {
        try {
            return Double.valueOf(node.asString("").strip());
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
