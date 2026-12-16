package com.unaibermudez.tripmap.routing;

import java.io.IOException;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import org.springframework.http.HttpHeaders;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Cliente de {@code /route} de OSRM, a una petición por {@code min-interval} como mucho. */
@Component
class OsrmClient {

    private final RestClient client;
    private final JsonMapper json;
    private final long intervalNanos;
    private long nextFree = System.nanoTime();

    OsrmClient(RoutingProperties properties, JsonMapper json) {
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(properties.timeout()).build());
        factory.setReadTimeout(properties.timeout());
        this.client = RestClient.builder().requestFactory(factory).baseUrl(properties.baseUrl())
                .defaultHeader(HttpHeaders.USER_AGENT, properties.userAgent())
                // Sin deflate: el de OSRM va sin cabecera zlib y Java no lo descomprime.
                .defaultHeader(HttpHeaders.ACCEPT_ENCODING, "gzip")
                .build();
        this.json = json;
        this.intervalNanos = properties.minInterval().toNanos();
    }

    /** La ruta en coche que pasa por los puntos en orden; vacío si no hay carretera entre ellos. */
    Optional<Route> route(List<List<Double>> points) {
        String path = points.stream().map(p -> p.get(0) + "," + p.get(1)).collect(Collectors.joining(";"));
        waitTurn();
        String body;
        try {
            // Sin retrieve(): OSRM contesta «no hay ruta» con un 400 y el motivo en el cuerpo.
            body = client.get()
                    .uri("/route/v1/driving/" + path + "?overview=full&geometries=geojson")
                    .exchange((request, response) -> {
                        if (response.getStatusCode().is2xxSuccessful() || response.getStatusCode().value() == 400) {
                            return new String(response.getBody().readAllBytes(), StandardCharsets.UTF_8);
                        }
                        throw new IOException("OSRM respondió " + response.getStatusCode().value());
                    });
        } catch (RestClientException | java.io.UncheckedIOException e) {
            // La causa (timeout, DNS, TLS, código HTTP) es lo que dice qué ha pasado.
            throw new RoutingUnavailableException("OSRM no disponible: " + e.getCause());
        }
        return parse(body);
    }

    private Optional<Route> parse(String body) {
        JsonNode root;
        try {
            root = json.readTree(body);
        } catch (JacksonException | IllegalArgumentException e) {
            throw new RoutingUnavailableException("OSRM devolvió un cuerpo ilegible");
        }
        String code = root == null ? "" : root.path("code").asString("");
        if (code.equals("NoRoute") || code.equals("NoSegment")) {
            return Optional.empty();
        }
        JsonNode route = root == null ? null : root.path("routes").path(0);
        List<List<Double>> line = new ArrayList<>();
        if (code.equals("Ok")) {
            for (JsonNode point : route.path("geometry").path("coordinates")) {
                line.add(List.of(point.path(0).asDouble(), point.path(1).asDouble()));
            }
        }
        if (line.size() < 2) {
            throw new RoutingUnavailableException("OSRM no devolvió una ruta: " + code);
        }
        return Optional.of(new Route(line, route.path("distance").asDouble(), route.path("duration").asDouble()));
    }

    /** Política del servidor público: no más de una petición por intervalo en toda la app. */
    private void waitTurn() {
        long wait;
        synchronized (this) {
            long now = System.nanoTime();
            long slot = Math.max(now, nextFree);
            wait = slot - now;
            nextFree = slot + intervalNanos;
        }
        if (wait > 0) {
            try {
                Thread.sleep(wait / 1_000_000, (int) (wait % 1_000_000));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new RoutingUnavailableException("Interrumpido esperando turno");
            }
        }
    }
}
