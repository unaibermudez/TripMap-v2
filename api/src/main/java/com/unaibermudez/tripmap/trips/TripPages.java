package com.unaibermudez.tripmap.trips;

import java.util.Optional;
import org.springframework.web.util.HtmlUtils;

/**
 * Las etiquetas de la cabecera de la página de un viaje (título y Open Graph), para que el enlace se vea
 * bien al compartirlo. Lo usan {@code /t/{slug}} y, desde {@code sharing}, {@code /s/{token}}.
 */
public final class TripPages {

    private TripPages() {
    }

    /**
     * Pone el título y las etiquetas Open Graph del viaje en el {@code index.html}. {@code path} es la
     * dirección de la página ({@code /t/slug} o {@code /s/token}). Con {@code secret} se pide además que
     * no se indexe y que no mande el {@code Referer}: la dirección lleva un secreto.
     */
    public static String inject(String html, TripView trip, String origin, String path, boolean secret) {
        String title = trip.title() + " · TripMap";
        StringBuilder tags = new StringBuilder();
        tag(tags, "og:title", title);
        tag(tags, "og:description", description(trip));
        tag(tags, "og:type", "website");
        tag(tags, "og:url", origin + path);
        firstPhoto(trip).ifPresent(src -> tag(tags, "og:image", src.startsWith("/") ? origin + src : src));
        if (secret) {
            tags.append("    <meta name=\"robots\" content=\"noindex\" />\n");
            tags.append("    <meta name=\"referrer\" content=\"no-referrer\" />\n");
        }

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

    private static String description(TripView trip) {
        if (trip.description() != null && !trip.description().isBlank()) {
            return trip.description();
        }
        var chapters = trip.itinerary().chapters();
        long stops = chapters.stream().mapToLong(chapter -> chapter.stops().size()).sum();
        return stops + " paradas en " + chapters.size() + " capítulos";
    }

    private static Optional<String> firstPhoto(TripView trip) {
        return trip.itinerary().chapters().stream()
                .flatMap(chapter -> chapter.stops().stream())
                .flatMap(stop -> stop.photos().stream())
                .map(ItineraryDocument.PhotoDoc::src)
                .findFirst();
    }
}
