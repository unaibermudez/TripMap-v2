package com.unaibermudez.tripmap.identity;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * El servidor MCP (ADR 0011). {@code resource} es la dirección pública de
 * {@code /mcp}, la única audiencia para la que se emiten tokens;
 * {@code reuseGrace}, el margen en el que repetir un refresh recién rotado se
 * toma como un reintento y no como un robo.
 */
@ConfigurationProperties("tripmap.mcp")
record McpProperties(boolean enabled, String resource, Duration codeTtl, Duration accessTtl, Duration refreshTtl,
        Duration connectionTtl, Duration reuseGrace, int maxConnections) {
}
