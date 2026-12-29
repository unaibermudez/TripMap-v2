package com.unaibermudez.tripmap.trips;

import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.web.util.HtmlUtils;
import org.springframework.web.util.UriUtils;

/**
 * Las etiquetas de la cabecera de la página de un viaje (título y Open Graph), para que el enlace se vea
 * bien al compartirlo. Lo usan {@code /t/{slug}} y, desde {@code sharing}, {@code /s/{token}}.
 */
public final class TripPages {

    /** La variante que se ofrece a quien pinta la vista previa: la grande pesa demasiado para algunos. */
    private static final int PREVIEW_SIZE = 1200;
    private static final Pattern UPLOADED = Pattern.compile("/media/[0-9a-f-]{36}/large");
    private static final int DESCRIPTION_LENGTH = 200;
    /** Lo que se mira del relato: de sobra para la descripción, y acota las regex de Markdown. */
    private static final int BODY_PREFIX = 2000;
    private static final Pattern UNFINISHED_LINK = Pattern.compile("!?\\[[^\\[\\]]*+(](\\([^)]*+)?)?$");

    private TripPages() {
    }

    /**
     * Pone el título y las etiquetas Open Graph del viaje en el {@code index.html}. {@code path} es la
     * dirección de la página ({@code /t/slug} o {@code /s/token}). Con {@code secret} se pide además que
     * no se indexe y que no mande el {@code Referer}: la dirección lleva un secreto.
     */
    public static String inject(String html, TripView trip, String origin, String path, boolean secret) {
        return inject(html, trip, null, origin, path, secret);
    }

    /**
     * La página pública, que además admite la parada del {@code ?stop=}: con una que no sea del viaje
     * (o {@code null}) sale lo mismo que sin ella.
     */
    static String injectPublic(String html, TripView trip, String stopSlug, String origin, String path) {
        ItineraryDocument.StopDoc stop = trip.itinerary().chapters().stream()
                .flatMap(chapter -> chapter.stops().stream())
                .filter(candidate -> candidate.slug().equals(stopSlug))
                .findFirst().orElse(null);
        return inject(html, trip, stop, origin, path, false);
    }

    private static String inject(String html, TripView trip, ItineraryDocument.StopDoc stop, String origin,
            String path, boolean secret) {
        String title = (stop == null ? "" : stop.name() + " · ") + trip.title() + " · TripMap";
        StringBuilder tags = new StringBuilder();
        tag(tags, "og:title", title);
        tag(tags, "og:description", stop == null ? description(trip) : description(trip, stop));
        tag(tags, "og:type", "website");
        // El slug es el guardado, no el que ha llegado en la petición.
        tag(tags, "og:url", origin + path + (stop == null ? "" : "?stop=" + UriUtils.encodeQueryParam(stop.slug(), "UTF-8")));
        if (stop == null) {
            firstPhoto(trip).ifPresent(photo -> tag(tags, "og:image", absolute(origin, photo.src())));
        } else {
            stopImage(tags, trip, stop, origin);
        }
        if (!secret) {
            tags.append("    <link rel=\"canonical\" href=\"")
                    .append(HtmlUtils.htmlEscape(origin + path, "UTF-8")).append("\" />\n");
        }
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

    /** La primera foto de la parada y, sin ella, la del viaje, con lo que se sepa de ella. */
    private static void stopImage(StringBuilder tags, TripView trip, ItineraryDocument.StopDoc stop, String origin) {
        boolean own = !stop.photos().isEmpty();
        ItineraryDocument.PhotoDoc photo = own ? stop.photos().getFirst() : firstPhoto(trip).orElse(null);
        if (photo == null) {
            return;
        }
        String src = photo.src();
        Integer width = photo.width();
        Integer height = photo.height();
        boolean sized = width != null && height != null && width > 0 && height > 0;
        // Solo las subidas tienen variantes, y solo las mayores que ella (`PhotoProcessor`).
        if (sized && Math.max(width, height) > PREVIEW_SIZE && UPLOADED.matcher(src).matches()) {
            src = src.substring(0, src.length() - "large".length()) + "w" + PREVIEW_SIZE;
            double scale = (double) PREVIEW_SIZE / Math.max(width, height);
            width = (int) Math.round(width * scale);
            height = (int) Math.round(height * scale);
        }
        String url = absolute(origin, src);
        String alt = photo.caption() != null && !photo.caption().isBlank() ? photo.caption()
                : own ? stop.name() : null;
        tag(tags, "og:image", url);
        if (sized) {
            tag(tags, "og:image:width", width.toString());
            tag(tags, "og:image:height", height.toString());
        }
        meta(tags, "name", "twitter:card", "summary_large_image");
        meta(tags, "name", "twitter:image", url);
        if (alt != null) {
            tag(tags, "og:image:alt", alt);
            meta(tags, "name", "twitter:image:alt", alt);
        }
    }

    private static String absolute(String origin, String src) {
        return src.startsWith("/") ? origin + src : src;
    }

    private static void tag(StringBuilder out, String property, String content) {
        meta(out, "property", property, content);
    }

    private static void meta(StringBuilder out, String key, String name, String content) {
        out.append("    <meta ").append(key).append("=\"").append(name).append("\" content=\"")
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

    /** El principio del relato sin las marcas de Markdown; sin relato, el título de la parada. */
    private static String description(TripView trip, ItineraryDocument.StopDoc stop) {
        String text = prefix(stop.body())
                .replaceAll("!\\[[^\\]]*]\\([^)]*\\)", "")
                .replaceAll("\\[([^\\]]*)]\\([^)]*\\)", "$1")
                .replaceAll("(?m)^\\s*(#{1,6}|>|[-*+]|\\d+\\.)\\s+", "")
                .replaceAll("[*_`~]{2,}|[*`]", "")
                .replaceAll("\\s+", " ")
                .strip();
        if (text.isEmpty()) {
            return stop.title().isBlank() ? description(trip) : stop.title();
        }
        if (text.length() <= DESCRIPTION_LENGTH) {
            return text;
        }
        int cut = text.lastIndexOf(' ', DESCRIPTION_LENGTH);
        if (cut < 0) {
            // Sin partir un emoji por la mitad.
            cut = text.offsetByCodePoints(0, text.codePointCount(0, DESCRIPTION_LENGTH) - 1);
        }
        return text.substring(0, cut) + "…";
    }

    /** El principio del relato, sin dejar a medias un emoji ni un enlace de Markdown. */
    private static String prefix(String body) {
        if (body.length() <= BODY_PREFIX) {
            return body;
        }
        int end = Character.isHighSurrogate(body.charAt(BODY_PREFIX - 1)) ? BODY_PREFIX - 1 : BODY_PREFIX;
        return UNFINISHED_LINK.matcher(body.substring(0, end)).replaceFirst("");
    }

    private static Optional<ItineraryDocument.PhotoDoc> firstPhoto(TripView trip) {
        return trip.itinerary().chapters().stream()
                .flatMap(chapter -> chapter.stops().stream())
                .flatMap(stop -> stop.photos().stream())
                .findFirst();
    }
}
