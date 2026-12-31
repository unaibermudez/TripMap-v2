package com.unaibermudez.tripmap.identity;

import io.swagger.v3.oas.annotations.Hidden;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * El principio de una conexión (ADR 0011): los metadatos con los que un asistente encuentra las rutas
 * y {@code /oauth/authorize}, que abre su navegador. Los metadatos del recurso los sirve Spring
 * Security, con lo que pone {@link McpSecurityConfig}.
 */
@RestController
@Hidden
class McpAuthorizeController {

    static final List<String> SCOPES = List.of("trips:write", "trips:publish", "trips:delete");

    /** Un SHA-256 en base64url. */
    private static final Pattern CHALLENGE = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final int MAX_STATE = 2048;
    /** Texto fijo: nada de lo que trae la petición. */
    private static final String ERROR_PAGE = """
            <!doctype html>
            <html lang="es">
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>No se puede conectar · TripMap</title>
            <h1>No se puede conectar</h1>
            <p>TripMap no reconoce al asistente que ha abierto esta página, o no ha podido comprobarlo.
            No se ha compartido nada. Vuelve a intentarlo desde el asistente.</p>
            <p><a href="/">Ir a TripMap</a></p>
            </html>
            """;

    private final McpClients clients;
    private final McpRequests requests;
    private final McpProperties properties;

    McpAuthorizeController(McpClients clients, McpRequests requests, McpProperties properties) {
        this.clients = clients;
        this.requests = requests;
        this.properties = properties;
    }

    /** RFC 8414. */
    @GetMapping("/.well-known/oauth-authorization-server")
    Map<String, Object> metadata() {
        String issuer = properties.issuer();
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("issuer", issuer);
        metadata.put("authorization_endpoint", issuer + "/oauth/authorize");
        metadata.put("token_endpoint", issuer + "/oauth/token");
        metadata.put("revocation_endpoint", issuer + "/oauth/revoke");
        metadata.put("response_types_supported", List.of("code"));
        metadata.put("response_modes_supported", List.of("query"));
        metadata.put("grant_types_supported", List.of("authorization_code", "refresh_token"));
        metadata.put("token_endpoint_auth_methods_supported", List.of("none"));
        metadata.put("revocation_endpoint_auth_methods_supported", List.of("none"));
        metadata.put("code_challenge_methods_supported", List.of("S256"));
        metadata.put("scopes_supported", SCOPES);
        metadata.put("authorization_response_iss_parameter_supported", true);
        metadata.put("client_id_metadata_document_supported", true);
        return metadata;
    }

    /**
     * Guarda la solicitud y lleva a la pantalla que la enseña. {@code scope} no se mira: qué puede hacer
     * lo marca la persona, y el asistente lo sabe por la respuesta del token.
     */
    @GetMapping("/oauth/authorize")
    ResponseEntity<String> authorize(HttpServletRequest request) {
        String redirectUri = single(request, "redirect_uri");
        Optional<McpClients.Client> client = Optional.ofNullable(single(request, "client_id")).flatMap(clients::find)
                .filter(found -> redirectUri != null && found.accepts(redirectUri));
        if (client.isEmpty()) {
            // Sin saber a quién se vuelve no se redirige: sería mandar a la persona donde diga cualquiera.
            return ResponseEntity.badRequest().contentType(new MediaType(MediaType.TEXT_HTML, StandardCharsets.UTF_8))
                    .body(ERROR_PAGE);
        }
        String state = single(request, "state");
        if (state != null && (state.length() > MAX_STATE || state.indexOf('\0') >= 0)) {
            return redirect(requests.callback(redirectUri, "error", "invalid_request", null));
        }
        String error = error(request);
        if (error != null) {
            return redirect(requests.callback(redirectUri, "error", error, state));
        }
        return redirect("/conectar?solicitud="
                + requests.create(client.get(), redirectUri, single(request, "code_challenge"), state));
    }

    private String error(HttpServletRequest request) {
        if (request.getParameterMap().values().stream().anyMatch(values -> values.length > 1)) {
            return "invalid_request";
        }
        String responseType = single(request, "response_type");
        String challenge = single(request, "code_challenge");
        if (responseType == null || challenge == null || !CHALLENGE.matcher(challenge).matches()
                || !"S256".equals(single(request, "code_challenge_method"))) {
            return "invalid_request";
        }
        if (!responseType.equals("code")) {
            return "unsupported_response_type";
        }
        return properties.resource().equals(single(request, "resource")) ? null : "invalid_target";
    }

    /** Null si falta o viene repetido. */
    private static String single(HttpServletRequest request, String name) {
        String[] values = request.getParameterValues(name);
        return values == null || values.length != 1 ? null : values[0];
    }

    private static ResponseEntity<String> redirect(String location) {
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(location)).build();
    }
}
