package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.platform.SpaIndex;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;
import org.springframework.web.util.UriUtils;

/**
 * La página de un viaje público: el {@code index.html} de la SPA con las
 * etiquetas Open Graph y el título del viaje, para que el enlace se vea bien
 * al compartirlo. Si el viaje no existe o no es público se sirve el
 * {@code index.html} intacto con un 404, y el cliente pinta «Viaje no encontrado».
 */
@Controller
class TripPageController {

    private static final MediaType HTML = new MediaType("text", "html", StandardCharsets.UTF_8);

    private final PublicTripService service;
    private final SpaIndex spa;

    TripPageController(PublicTripService service, SpaIndex spa) {
        this.service = service;
        this.spa = spa;
    }

    @GetMapping(value = "/t/{slug}", produces = "text/html;charset=UTF-8")
    ResponseEntity<String> page(@PathVariable String slug, HttpServletRequest request) {
        Optional<String> index = spa.html();
        if (index.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Optional<TripView> trip = service.findTrip(slug);
        if (trip.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).contentType(HTML).body(index.get());
        }
        String origin = ServletUriComponentsBuilder.fromContextPath(request).build().toUriString();
        return ResponseEntity.ok().contentType(HTML).body(TripPages.injectPublic(index.get(), trip.get(),
                stopParameter(request.getQueryString()), origin, "/t/" + trip.get().slug()));
    }

    /**
     * El {@code ?stop=}, o {@code null} si falta, se repite o está mal codificado. Se lee de la query sin
     * descodificar: con {@code getParameter} (o {@code @RequestParam}), Tomcat responde 400 a una URL mal
     * codificada, y esta página tiene que verse igual.
     */
    private static String stopParameter(String query) {
        if (query == null) {
            return null;
        }
        List<String> values = Arrays.stream(query.split("&"))
                .filter(pair -> pair.startsWith("stop="))
                .map(pair -> pair.substring("stop=".length()))
                .toList();
        if (values.size() != 1) {
            return null;
        }
        try {
            return UriUtils.decode(values.getFirst(), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
