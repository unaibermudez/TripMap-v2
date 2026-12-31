package com.unaibermudez.tripmap.mcp;

import com.unaibermudez.tripmap.identity.McpCallers;
import io.swagger.v3.oas.annotations.Hidden;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * La puerta de {@code /mcp}: comprueba lo común y le pasa la petición al transporte de su generación.
 * El token ya lo ha comprobado la cadena de seguridad, en cada petición. Solo hay {@code POST}: sin
 * sesiones ni canales abiertos, un {@code GET} o un {@code DELETE} dan 405.
 */
@Hidden
@RestController
@ConditionalOnBooleanProperty("tripmap.mcp.enabled")
class McpController {

    static final String PATH = "/mcp";

    /** Las que empiezan con {@code initialize}. Las posteriores declaran la suya en cada petición. */
    private static final Set<String> LEGACY_VERSIONS = Set.of("2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25");

    private final McpTransports transports;
    private final McpLimits limits;
    private final McpCallers callers;

    McpController(McpTransports transports, McpLimits limits, McpCallers callers) {
        this.transports = transports;
        this.limits = limits;
        this.callers = callers;
    }

    @PostMapping(PATH)
    void handle(HttpServletRequest request, HttpServletResponse response) throws ServletException, IOException {
        // Los asistentes llaman desde su servidor. Un Origin es una página web, y ninguna tiene que llegar aquí.
        if (request.getHeader(HttpHeaders.ORIGIN) != null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No se admiten peticiones desde una página web");
        }
        if (request.getContentLengthLong() > McpTransports.MAX_BODY_BYTES) {
            throw new ResponseStatusException(HttpStatus.CONTENT_TOO_LARGE, "La petición pasa de 2 MB");
        }
        try (McpLimits.Slot slot = limits.enter(callers.current())) {
            (isModern(request) ? transports.modern() : transports.legacy()).service(request, response);
        }
    }

    private static boolean isModern(HttpServletRequest request) {
        String version = request.getHeader("MCP-Protocol-Version");
        return request.getHeader("Mcp-Method") != null || version != null && !LEGACY_VERSIONS.contains(version);
    }
}
