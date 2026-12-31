package com.unaibermudez.tripmap.trips;

import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.UnaryOperator;
import org.locationtech.jts.geom.Point;

/**
 * El itinerario como documento: capítulos con sus paradas anidadas, con la
 * misma forma que usa el cliente. Las coordenadas van como {@code [lng, lat]}.
 */
@Schema(description = "La ruta de un viaje: capítulos en orden, cada uno con sus paradas.")
public record ItineraryDocument(
        @Schema(requiredMode = RequiredMode.REQUIRED) List<ChapterDoc> chapters) {

    /** El itinerario guardado de un viaje; hace falta una transacción abierta para cargar capítulos y paradas. */
    static ItineraryDocument of(Trip trip) {
        return new ItineraryDocument(trip.getChapters().stream()
                .map(chapter -> new ChapterDoc(chapter.getId(), chapter.getTitle(), chapter.getSubtitle(),
                        chapter.getColor(), chapter.getStops().stream().map(ItineraryDocument::stopDoc).toList()))
                .toList());
    }

    /** El documento con otra dirección en sus fotos. Vale para uno sin validar: los nulos se quedan como están. */
    ItineraryDocument mapPhotoSrc(UnaryOperator<String> mapper) {
        return new ItineraryDocument(map(chapters, chapter -> new ChapterDoc(chapter.id(), chapter.title(),
                chapter.subtitle(), chapter.color(), map(chapter.stops(), stop -> new StopDoc(stop.id(), stop.slug(),
                        stop.name(), stop.title(), stop.country(), stop.coords(), stop.dayStart(), stop.dayEnd(),
                        stop.body(), stop.arrivalMode(), stop.arrivalVia(), map(stop.photos(),
                                photo -> photo.src() == null ? photo : new PhotoDoc(mapper.apply(photo.src()),
                                        photo.caption(), photo.date(), photo.width(), photo.height(),
                                        photo.focus())))))));
    }

    private static <T> List<T> map(List<T> items, UnaryOperator<T> mapper) {
        return items == null ? null : items.stream().map(item -> item == null ? null : mapper.apply(item)).toList();
    }

    private static StopDoc stopDoc(Stop stop) {
        List<List<Double>> via = new ArrayList<>();
        if (stop.getArrivalVia() != null) {
            for (int i = 0; i < stop.getArrivalVia().getNumGeometries(); i++) {
                via.add(lngLat((Point) stop.getArrivalVia().getGeometryN(i)));
            }
        }
        return new StopDoc(stop.getId(), stop.getSlug(), stop.getName(), stop.getTitle(), stop.getCountry(),
                lngLat(stop.getPoint()), stop.getDayStart(), stop.getDayEnd(), stop.getBody(), stop.getArrivalMode(),
                via, stop.getPhotos());
    }

    private static List<Double> lngLat(Point point) {
        return List.of(point.getX(), point.getY());
    }

    /** {@code id} es nulo cuando el documento es una entrada (el servidor lo asigna). */
    @Schema(description = "Un capítulo: un tramo del viaje con su color y sus paradas.")
    public record ChapterDoc(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String subtitle,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Color hex de 6 dígitos.",
                    example = "#2a7f62") String color,
            @Schema(requiredMode = RequiredMode.REQUIRED) List<StopDoc> stops) {
    }

    /** Las paradas llevan el tramo de llegada dentro; la primera del viaje no tiene. */
    @Schema(description = "Una parada, con el tramo por el que se llega a ella.")
    public record StopDoc(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Identificador legible, único en el viaje. Es el que lleva `?stop=` en la URL.")
            String slug,
            @Schema(requiredMode = RequiredMode.REQUIRED) String name,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Código ISO 3166-1 alfa-2.",
                    example = "IS") String country,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "[lng, lat], como GeoJSON.",
                    minLength = 2, maxLength = 2, example = "[-21.12, 64.27]") List<Double> coords,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Día del viaje, desde el 1.",
                    minimum = "1") Integer dayStart,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Último día en la parada; nulo si es el mismo que `dayStart`.") Integer dayEnd,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Relato en Markdown.") String body,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Cómo se llega a la parada; nulo en la primera del viaje.")
            Stop.TravelMode arrivalMode,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Puntos [lng, lat] por los que forzar el tramo de llegada.")
            List<List<Double>> arrivalVia,
            @Schema(requiredMode = RequiredMode.REQUIRED) List<PhotoDoc> photos) {
    }

    /** Temporal hasta M5, cuando las fotos tengan su tabla. */
    @Schema(description = "Una foto de la parada.")
    public record PhotoDoc(
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Ruta o URL absoluta de la imagen.")
            String src,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String caption,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true, description = "Fecha ISO (AAAA-MM-DD).")
            String date,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Ancho en píxeles.") Integer width,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "Alto en píxeles.") Integer height,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true,
                    description = "Punto de enfoque para el recorte (`object-position`): \"50% 62%\".",
                    example = "50% 62%") String focus) {
    }
}
