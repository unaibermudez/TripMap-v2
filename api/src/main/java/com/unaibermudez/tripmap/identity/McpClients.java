package com.unaibermudez.tripmap.identity;

import java.io.IOException;
import java.net.URI;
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
    private static final int MAX_NAME = 80;

    private static final Pattern LOOPBACK = Pattern.compile("(http://(?:localhost|127\\.0\\.0\\.1))(?::\\d{1,5})?(/.*)?");

    private final McpClientDocuments documents;
    private final McpProperties properties;
    private final JsonMapper json;
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    McpClients(McpClientDocuments documents, McpProperties properties, JsonMapper json) {
        this.documents = documents;
        this.properties = properties;
        this.json = json;
    }

    record Client(String id, String name, List<String> redirectUris) {

        /** Idéntica a una de las suyas. En este ordenador, el puerto puede ser cualquiera (RFC 8252, 7.3). */
        boolean accepts(String redirectUri) {
            return redirectUris.contains(redirectUri) || isLoopback(redirectUri)
                    && redirectUris.stream().filter(McpClients::isLoopback)
                            .anyMatch(own -> withoutPort(own).equals(withoutPort(redirectUri)));
        }
    }

    private record Cached(Optional<Client> client, Instant until) {
    }

    /** Vacío si no está en la lista o su documento no vale. */
    Optional<Client> find(String clientId) {
        if (!properties.clients().contains(clientId)) {
            return Optional.empty();
        }
        return cache.compute(clientId, (id, cached) -> {
            Instant now = Instant.now();
            if (cached != null && cached.until().isAfter(now)) {
                return cached;
            }
            try {
                return new Cached(Optional.of(read(id)), now.plus(TTL));
            } catch (IOException | JacksonException | IllegalArgumentException e) {
                log.warn("El documento del cliente {} no vale", id, e);
                return new Cached(Optional.empty(), now.plus(FAILURE_TTL));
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
