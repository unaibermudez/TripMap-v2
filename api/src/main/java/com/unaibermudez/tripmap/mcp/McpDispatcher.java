package com.unaibermudez.tripmap.mcp;

import com.unaibermudez.tripmap.identity.McpCallers;
import com.unaibermudez.tripmap.platform.RateLimitedException;
import com.unaibermudez.tripmap.trips.ItineraryValidationException;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.stereotype.Component;
import org.springframework.web.ErrorResponseException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** El único sitio por el que se llama a una herramienta: permiso, último uso y errores. */
@Component
@ConditionalOnBooleanProperty("tripmap.mcp.enabled")
class McpDispatcher {

    private static final Logger log = LoggerFactory.getLogger(McpDispatcher.class);

    static final String NOT_GRANTED = "Esta conexión no tiene permiso para esto. La persona tiene que desconectar "
            + "TripMap en su asistente, volver a conectarlo y marcar el permiso.";
    /** Errores de validación que se cuentan: una ruta mal hecha puede dar miles. */
    private static final int MAX_ERRORS = 30;
    static final String FAILED = "TripMap no ha podido hacerlo. Prueba otra vez dentro de un rato.";

    record Result(String text, boolean error) {
    }

    private final List<McpTool> tools;
    private final McpCallers callers;
    private final McpLimits limits;
    private final JsonMapper json;

    McpDispatcher(List<McpTool> tools, McpCallers callers, McpLimits limits, JsonMapper json) {
        this.tools = List.copyOf(tools);
        this.callers = callers;
        this.limits = limits;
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
            if (!tool.readOnly()) {
                limits.checkWrite(callers.current(), tool.scope());
            }
            callers.markUsed(callers.current());
            return new Result(json.writeValueAsString(tool.handler().apply(arguments == null ? Map.of() : arguments)),
                    false);
        } catch (RateLimitedException e) {
            return new Result("Demasiadas peticiones. Espera " + e.getRetryAfterSeconds() + " segundos.", true);
        } catch (ItineraryValidationException e) {
            return new Result("No se ha guardado nada: la ruta no cumple las reglas." + list(e.getViolations()), true);
        } catch (ErrorResponseException e) {
            String detail = e.getBody().getDetail();
            Map<String, Object> properties = e.getBody().getProperties();
            Object errors = properties == null ? null : properties.get("errors");
            return new Result(detail == null ? FAILED : errors == null ? detail : detail + list(errors), true);
        } catch (RuntimeException e) {
            // Sin el mensaje ni la traza: el de una consulta puede llevar textos del viaje.
            log.error("Falla la herramienta {}: {} en {}", tool.name(), e.getClass().getName(),
                    e.getStackTrace().length == 0 ? "?" : e.getStackTrace()[0]);
            return new Result(FAILED, true);
        }
    }

    /** Una línea por error, con su puntero al campo. Todos los de la API tienen la misma forma. */
    private String list(Object errors) {
        StringBuilder text = new StringBuilder();
        JsonNode all = json.valueToTree(errors);
        all.valueStream().limit(MAX_ERRORS).forEach(error -> text.append("\n- ")
                .append(error.path("pointer").asString("")).append(": ").append(error.path("message").asString("")));
        return all.size() > MAX_ERRORS ? text + "\n- Y " + (all.size() - MAX_ERRORS) + " más." : text.toString();
    }
}
