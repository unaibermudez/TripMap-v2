package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.platform.SpaIndex;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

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
        // Con `?stop=` repetido no se elige ninguna. Se leen los valores tal cual: `@RequestParam` parte por comas.
        String[] stops = request.getParameterValues("stop");
        String stop = stops != null && stops.length == 1 ? stops[0] : null;
        return ResponseEntity.ok().contentType(HTML)
                .body(TripPages.injectPublic(index.get(), trip.get(), stop, origin, "/t/" + trip.get().slug()));
    }
}
