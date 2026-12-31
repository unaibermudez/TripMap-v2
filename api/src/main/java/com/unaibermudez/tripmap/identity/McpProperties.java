package com.unaibermudez.tripmap.identity;

import java.net.URI;
import java.time.Duration;
import java.util.List;
import java.util.stream.Stream;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * El servidor MCP (ADR 0011). {@code issuer} es el origen público de la web, sin barra final: los
 * clientes lo comparan carácter a carácter. {@code clients} y {@code extraClients}, los únicos
 * {@code client_id} admitidos; {@code reuseGrace}, el margen en el que repetir un refresh recién
 * rotado se toma como un reintento y no como un robo.
 */
@ConfigurationProperties("tripmap.mcp")
record McpProperties(boolean enabled, String issuer, List<String> clients, List<String> extraClients,
        Duration requestTtl, Duration codeTtl, Duration accessTtl, Duration refreshTtl, Duration connectionTtl,
        Duration reuseGrace, int maxConnections) {

    McpProperties {
        issuer = issuer.strip().replaceAll("/+$", "");
        // Apagado no se mira: un valor que no se usa no puede impedir que la aplicación arranque.
        if (enabled) {
            URI uri = URI.create(issuer);
            if (uri.getHost() == null || !uri.getRawPath().isEmpty() || uri.getRawQuery() != null) {
                throw new IllegalArgumentException("tripmap.mcp.issuer tiene que ser un origen, sin ruta: " + issuer);
            }
        }
        clients = Stream.of(clients, extraClients).filter(list -> list != null).flatMap(List::stream).toList();
        extraClients = List.of();
    }

    /** La dirección de {@code /mcp}: la única audiencia de los tokens. */
    String resource() {
        return issuer + "/mcp";
    }

    /** Dónde están los metadatos de {@code /mcp}: con su ruta detrás del prefijo (RFC 9728, 3.1). */
    String resourceMetadata() {
        return issuer + "/.well-known/oauth-protected-resource/mcp";
    }
}
