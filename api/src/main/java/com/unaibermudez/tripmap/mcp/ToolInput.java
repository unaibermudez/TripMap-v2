package com.unaibermudez.tripmap.mcp;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** El esquema de lo que recibe una herramienta y la lectura de sus argumentos, ya validados contra él. */
final class ToolInput {

    private ToolInput() {
    }

    /** Un objeto que no admite campos desconocidos. */
    static Map<String, Object> object(Map<String, Object> properties, List<String> required) {
        return Map.of("type", "object", "properties", properties, "required", required, "additionalProperties", false);
    }

    static Map<String, Object> type(Object type, String description) {
        return Map.of("type", type, "description", description);
    }

    static int number(Map<String, Object> arguments, String name, int fallback) {
        return arguments.get(name) instanceof Number number ? number.intValue() : fallback;
    }

    /** Un id mal escrito contesta lo mismo que uno que no existe. */
    static UUID uuid(Map<String, Object> arguments, String name, String notFound) {
        try {
            return UUID.fromString(String.valueOf(arguments.get(name)));
        } catch (IllegalArgumentException e) {
            throw notFound(notFound);
        }
    }

    static ResponseStatusException notFound(String reason) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, reason);
    }
}
