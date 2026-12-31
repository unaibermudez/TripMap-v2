package com.unaibermudez.tripmap.sharing;

import com.unaibermudez.tripmap.platform.SpaIndex;
import com.unaibermudez.tripmap.trips.SharedTrips;
import com.unaibermudez.tripmap.trips.TripPages;
import com.unaibermudez.tripmap.trips.TripView;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/**
 * La página de un viaje por enlace: el {@code index.html} de la SPA con las etiquetas Open Graph del viaje,
 * como {@code /t/{slug}}. La dirección lleva el secreto en la ruta, así que la respuesta pide no indexarse
 * ({@code X-Robots-Tag} y {@code <meta robots>}), no mandar el {@code Referer} a quien se pida desde la
 * página (teselas del mapa incluidas) y no guardarse en cachés compartidas. Un enlace que no vale da el
 * {@code index.html} intacto con un 404 y el cliente pinta «enlace no válido».
 */
@Controller
class SharedTripPageController {

    private static final MediaType HTML = new MediaType("text", "html", StandardCharsets.UTF_8);

    private final ShareLinkService links;
    private final SharedTrips trips;
    private final PhotoLinks photos;
    private final SpaIndex spa;

    SharedTripPageController(ShareLinkService links, SharedTrips trips, PhotoLinks photos,
            SpaIndex spa) {
        this.links = links;
        this.trips = trips;
        this.photos = photos;
        this.spa = spa;
    }

    @GetMapping(value = "/s/{token}", produces = "text/html;charset=UTF-8")
    ResponseEntity<String> page(@PathVariable String token, HttpServletRequest request) {
        Optional<String> index = spa.html();
        if (index.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        Optional<TripView> trip = links.resolve(token)
                .flatMap(link -> trips.findView(link.getTripId()).map(view -> photos.withPermits(view, link.getId())));
        ResponseEntity.BodyBuilder response = trip.isPresent() ? ResponseEntity.ok()
                : ResponseEntity.status(HttpStatus.NOT_FOUND);
        response.contentType(HTML).cacheControl(CacheControl.noCache().cachePrivate())
                .header("Referrer-Policy", "no-referrer").header("X-Robots-Tag", "noindex");
        if (trip.isEmpty()) {
            return response.body(index.get());
        }
        String origin = ServletUriComponentsBuilder.fromContextPath(request).build().toUriString();
        return response.body(TripPages.inject(index.get(), trip.get(), origin, "/s/" + token, true));
    }
}
