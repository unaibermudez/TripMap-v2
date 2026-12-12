package com.unaibermudez.tripmap.geocoding.nominatim;

import com.unaibermudez.tripmap.geocoding.GeocodeResult;
import com.unaibermudez.tripmap.geocoding.GeocodingProperties;
import com.unaibermudez.tripmap.geocoding.GeocodingUnavailableException;
import java.net.http.HttpClient;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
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
 * Cliente de {@code /search} de Nominatim. Cualquier fallo (red, timeout,
 * 4xx, 5xx, 429, cuerpo ilegible) sale como {@link GeocodingUnavailableException}
 * sin propagar lo que contestó.
 */
@Component
public class NominatimClient {

    private static final Logger log = LoggerFactory.getLogger(NominatimClient.class);
    private static final Pattern COUNTRY = Pattern.compile("[A-Z]{2}");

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
