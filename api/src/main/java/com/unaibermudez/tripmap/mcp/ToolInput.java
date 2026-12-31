package com.unaibermudez.tripmap.mcp;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** El esquema de lo que recibe una herramienta y la lectura de sus argumentos, ya validados contra él. */
final class ToolInput {

    static final Map<String, Object> TRIP_ID = type("string", "El id del viaje.");
    static final Map<String, Object> VERSION = Map.of("type", "integer", "minimum", 0,
            "maximum", 9_007_199_254_740_991L, "description", "La `version` que devolvió la última lectura o el "
                    + "último cambio del viaje. Si ya no es la actual, no se guarda nada.");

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

    static UUID tripId(Map<String, Object> arguments) {
        return uuid(arguments, "id", "Viaje no encontrado");
    }

    static long version(Map<String, Object> arguments) {
        return ((Number) arguments.get("version")).longValue();
    }

    static ResponseStatusException notFound(String reason) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, reason);
    }
}
