package com.unaibermudez.tripmap.identity;

import java.io.IOException;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Los asistentes que se pueden conectar (ADR 0011): solo los de la lista, por {@code client_id}
 * exacto, que es la URL de un documento con su nombre y sus direcciones de vuelta.
 */
@Service
class McpClients {

    private static final Logger log = LoggerFactory.getLogger(McpClients.class);
    private static final Duration TTL = Duration.ofHours(1);
    /** Un documento que no se deja leer no se vuelve a pedir en cada intento. */
    private static final Duration FAILURE_TTL = Duration.ofMinutes(1);
    /** Hasta cuándo vale el último documento bueno si las descargas siguientes fallan. */
    private static final Duration MAX_STALE = Duration.ofDays(1);
    private static final int MAX_NAME = 80;

    private static final Pattern LOOPBACK = Pattern.compile("(http://(?:localhost|127\\.0\\.0\\.1))(?::\\d{1,5})?(/.*)?");

    private final McpClientDocuments documents;
    private final McpProperties properties;
    private final JsonMapper json;
    private final Clock clock;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    @Autowired
    McpClients(McpClientDocuments documents, McpProperties properties, JsonMapper json) {
        this(documents, properties, json, Clock.systemUTC());
    }

    McpClients(McpClientDocuments documents, McpProperties properties, JsonMapper json, Clock clock) {
        this.documents = documents;
        this.properties = properties;
        this.json = json;
        this.clock = clock;
    }

    record Client(String id, String name, List<String> redirectUris) {

        /** Idéntica a una de las suyas. En este ordenador, el puerto puede ser cualquiera (RFC 8252, 7.3). */
        boolean accepts(String redirectUri) {
            return redirectUris.contains(redirectUri) || isLoopback(redirectUri)
                    && redirectUris.stream().filter(McpClients::isLoopback)
                            .anyMatch(own -> withoutPort(own).equals(withoutPort(redirectUri)));
        }
    }

    /** {@code readAt}, cuándo se descargó ese documento; {@code until}, cuándo se vuelve a pedir. */
    private record Cached(Optional<Client> client, Instant readAt, Instant until) {
    }

    /** Vacío si no está en la lista o su documento no vale. */
    Optional<Client> find(String clientId) {
        if (!properties.clients().contains(clientId)) {
            return Optional.empty();
        }
        return cache.compute(clientId, (id, cached) -> {
            Instant now = clock.instant();
            if (cached != null && cached.until().isAfter(now)) {
                return cached;
            }
            try {
                return new Cached(Optional.of(read(id)), now, now.plus(TTL));
            } catch (IOException e) {
                log.warn("El documento del cliente {} no se puede descargar", id, e);
                if (cached != null && cached.readAt().plus(MAX_STALE).isAfter(now)) {
                    return new Cached(cached.client(), cached.readAt(), now.plus(FAILURE_TTL));
                }
                return new Cached(Optional.empty(), now, now.plus(FAILURE_TTL));
            } catch (JacksonException | IllegalArgumentException e) {
                // Descargado y no vale: el cliente lo ha cambiado, así que el anterior tampoco.
                log.warn("El documento del cliente {} no vale", id, e);
                return new Cached(Optional.empty(), now, now.plus(FAILURE_TTL));
            }
        }).client();
    }

    /** Si la dirección vuelve a un programa de este mismo ordenador. */
    static boolean isLoopback(String redirectUri) {
        return LOOPBACK.matcher(redirectUri).matches();
    }

    private static String withoutPort(String redirectUri) {
        Matcher matcher = LOOPBACK.matcher(redirectUri);
        return matcher.matches() ? matcher.replaceFirst("$1$2") : redirectUri;
    }

    private Client read(String id) throws IOException {
        JsonNode document = json.readTree(documents.fetch(URI.create(id)));
        require(id.equals(document.path("client_id").asString(null)), "client_id distinto de su dirección");
        // ChatGPT prefiere private_key_jwt y anuncia aparte los métodos que admite.
        require("none".equals(document.path("token_endpoint_auth_method").asString(null))
                || values(document, "token_endpoint_auth_methods_supported").contains("none"),
                "no admite ser un cliente público");
        String name = VisibleText.Validator.strip(document.path("client_name").asString(""));
        require(name.length() <= MAX_NAME && new VisibleText.Validator().isValid(name, null), "nombre no válido");
        List<String> redirectUris = values(document, "redirect_uris");
        require(!redirectUris.isEmpty() && redirectUris.stream().allMatch(McpClients::isValidRedirect),
                "redirect_uris no válidas");
        return new Client(id, name, redirectUris);
    }

    private static boolean isValidRedirect(String value) {
        URI uri = URI.create(value);
        return uri.getHost() != null && uri.getRawUserInfo() == null && uri.getRawFragment() == null
                && ("https".equals(uri.getScheme()) || isLoopback(value));
    }

    private static List<String> values(JsonNode document, String field) {
        List<String> values = new ArrayList<>();
        document.path(field).forEach(value -> values.add(value.asString("")));
        return List.copyOf(values);
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new IllegalArgumentException(message);
        }
    }
}
