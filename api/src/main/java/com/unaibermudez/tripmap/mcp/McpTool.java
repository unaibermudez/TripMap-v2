package com.unaibermudez.tripmap.mcp;

import com.unaibermudez.tripmap.identity.McpScope;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;

/**
 * Una herramienta, escrita una vez para las dos generaciones del protocolo. Sin permiso declarado no
 * se puede construir, así que la aplicación no arranca. La descripción es fija: nunca lleva textos de
 * un viaje. {@code handler} recibe los argumentos ya validados contra {@code inputSchema} y lo que
 * devuelve sale como JSON. {@code openWorld}, si llega más allá de los viajes de la persona.
 */
record McpTool(String name, String title, String description, McpScope scope, boolean readOnly, boolean destructive,
        boolean openWorld, Map<String, Object> inputSchema, Function<Map<String, Object>, Object> handler) {

    McpTool {
        Objects.requireNonNull(scope, () -> "La herramienta " + name + " no declara su permiso");
    }
}
