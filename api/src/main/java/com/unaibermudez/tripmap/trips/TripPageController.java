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
import org.springframework.web.util.HtmlUtils;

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
        Optional<PublicTripService.TripView> trip = service.findTrip(slug);
        if (trip.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).contentType(HTML).body(index.get());
        }
        String origin = ServletUriComponentsBuilder.fromContextPath(request).build().toUriString();
        return ResponseEntity.ok().contentType(HTML).body(inject(index.get(), trip.get(), origin));
    }

    static String inject(String html, PublicTripService.TripView trip, String origin) {
        String title = trip.title() + " · TripMap";
        StringBuilder tags = new StringBuilder();
        tag(tags, "og:title", title);
        tag(tags, "og:description", description(trip));
        tag(tags, "og:type", "website");
        tag(tags, "og:url", origin + "/t/" + trip.slug());
        firstPhoto(trip).ifPresent(src -> tag(tags, "og:image", src.startsWith("/") ? origin + src : src));

        String withTitle = replaceTitle(html, title);
        int head = withTitle.indexOf("</head>");
        if (head < 0) {
            return withTitle;
        }
        // Se inserta al principio de la línea de `</head>`, para conservar su sangría.
        int lineStart = withTitle.lastIndexOf('\n', head) + 1;
        return withTitle.substring(0, lineStart) + tags + withTitle.substring(lineStart);
    }

    /** Sin regex: el título del viaje puede llevar `$` o `\`. */
    private static String replaceTitle(String html, String title) {
        int start = html.indexOf("<title>");
        int end = html.indexOf("</title>");
        if (start < 0 || end < start) {
            return html;
        }
        return html.substring(0, start) + "<title>" + HtmlUtils.htmlEscape(title, "UTF-8") + html.substring(end);
    }

    private static void tag(StringBuilder out, String property, String content) {
        out.append("    <meta property=\"").append(property).append("\" content=\"")
                .append(HtmlUtils.htmlEscape(content, "UTF-8")).append("\" />\n");
    }

    private static String description(PublicTripService.TripView trip) {
        if (trip.description() != null && !trip.description().isBlank()) {
            return trip.description();
        }
        var chapters = trip.itinerary().chapters();
        long stops = chapters.stream().mapToLong(chapter -> chapter.stops().size()).sum();
        return stops + " paradas en " + chapters.size() + " capítulos";
    }

    private static Optional<String> firstPhoto(PublicTripService.TripView trip) {
        return trip.itinerary().chapters().stream()
                .flatMap(chapter -> chapter.stops().stream())
                .flatMap(stop -> stop.photos().stream())
                .map(ItineraryDocument.PhotoDoc::src)
                .findFirst();
    }
}
