package com.unaibermudez.tripmap.mcp;

import com.unaibermudez.tripmap.identity.McpCallers;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/** El único sitio por el que se llama a una herramienta: permiso, último uso y errores. */
@Component
@ConditionalOnBooleanProperty("tripmap.mcp.enabled")
class McpDispatcher {

    private static final Logger log = LoggerFactory.getLogger(McpDispatcher.class);

    static final String NOT_GRANTED = "Esta conexión no tiene permiso para esto. La persona tiene que desconectar "
            + "TripMap en su asistente, volver a conectarlo y marcar el permiso.";
    static final String FAILED = "TripMap no ha podido hacerlo. Prueba otra vez dentro de un rato.";

    record Result(String text, boolean error) {
    }

    private final List<McpTool> tools;
    private final McpCallers callers;
    private final JsonMapper json;

    McpDispatcher(List<McpTool> tools, McpCallers callers, JsonMapper json) {
        this.tools = List.copyOf(tools);
        this.callers = callers;
        this.json = json;
    }

    List<McpTool> all() {
        return tools;
    }

    /** Si la conexión de esta petición la puede usar: las demás no salen en la lista. */
    boolean isGranted(McpTool tool) {
        return callers.current().scopes().contains(tool.scope());
    }

    Result call(McpTool tool, Map<String, Object> arguments) {
        try {
            if (!isGranted(tool)) {
                return new Result(NOT_GRANTED, true);
            }
            callers.markUsed(callers.current());
            return new Result(json.writeValueAsString(tool.handler().apply(arguments == null ? Map.of() : arguments)),
                    false);
        } catch (ResponseStatusException e) {
            return new Result(e.getReason() == null ? FAILED : e.getReason(), true);
        } catch (RuntimeException e) {
            // Sin el mensaje ni la traza: el de una consulta puede llevar textos del viaje.
            log.error("Falla la herramienta {}: {} en {}", tool.name(), e.getClass().getName(),
                    e.getStackTrace().length == 0 ? "?" : e.getStackTrace()[0]);
            return new Result(FAILED, true);
        }
    }
}
