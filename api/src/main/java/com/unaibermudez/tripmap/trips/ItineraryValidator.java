package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.trips.ItineraryDocument.ChapterDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.PhotoDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.StopDoc;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * Las reglas del servidor sobre un itinerario completo. Devuelve todas las
 * violaciones, cada una con un JSON Pointer al campo dentro del documento.
 *
 * <p>Parte de las reglas de {@code loader.ts} de la v1. Las que la forma
 * anidada cumple por construcción (capítulo de cada parada, tramos únicos,
 * capítulos contiguos, cadena de tramos) no existen aquí. No se exige que los
 * días crezcan entre paradas consecutivas: la v1 tampoco lo hacía.
 */
@Component
public class ItineraryValidator {

    static final int MAX_CHAPTERS = 100;
    static final int MAX_STOPS = 500;
    static final int MAX_PHOTOS_PER_STOP = 50;
    static final int MAX_ARRIVAL_VIA = 50;
    static final int MAX_TITLE = 200;
    static final int MAX_SLUG = 100;
    static final int MAX_BODY = 20_000;
    static final int MAX_CAPTION = 500;
    static final int MAX_SRC = 500;
    static final int MAX_DAY = 3650;

    private static final Pattern SLUG = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    private static final Pattern COLOR = Pattern.compile("#[0-9a-fA-F]{6}");
    private static final Pattern COUNTRY = Pattern.compile("[A-Z]{2}");
    private static final Pattern FOCUS = Pattern.compile("(\\d{1,2}|100)% (\\d{1,2}|100)%");

    public List<ItineraryViolation> validate(ItineraryDocument document) {
        Run run = new Run();
        run.document(document);
        return run.violations;
    }

    /** @throws ItineraryValidationException si hay alguna violación */
    public void requireValid(ItineraryDocument document) {
        List<ItineraryViolation> violations = validate(document);
        if (!violations.isEmpty()) {
            throw new ItineraryValidationException(violations);
        }
    }

    private static final class Run {

        final List<ItineraryViolation> violations = new ArrayList<>();
        final Set<UUID> chapterIds = new HashSet<>();
        final Set<UUID> stopIds = new HashSet<>();
        final Set<String> slugs = new HashSet<>();
        int stopCount;

        void add(String pointer, String code, String message) {
            violations.add(new ItineraryViolation(pointer, code, message));
        }

        void document(ItineraryDocument document) {
            List<ChapterDoc> chapters = document == null ? null : document.chapters();
            if (chapters == null || chapters.isEmpty()) {
                add("/chapters", "chapters-empty", "El itinerario necesita al menos un capítulo.");
                return;
            }
            if (chapters.size() > MAX_CHAPTERS) {
                add("/chapters", "too-many-chapters", "Un itinerario admite como máximo " + MAX_CHAPTERS + " capítulos.");
            }
            int total = chapters.stream()
                    .mapToInt(c -> c == null || c.stops() == null ? 0 : c.stops().size())
                    .sum();
            if (total > MAX_STOPS) {
                add("/chapters", "too-many-stops", "Un itinerario admite como máximo " + MAX_STOPS + " paradas.");
            }
            for (int i = 0; i < chapters.size(); i++) {
                chapter("/chapters/" + i, chapters.get(i));
            }
        }

        void chapter(String at, ChapterDoc chapter) {
            if (chapter == null) {
                add(at, "chapter-required", "El capítulo no puede ser nulo.");
                return;
            }
            // El id es nulo en un capítulo nuevo: lo asigna el servidor.
            if (chapter.id() != null && !chapterIds.add(chapter.id())) {
                add(at + "/id", "chapter-id-duplicate", "Hay más de un capítulo con el id \"" + chapter.id() + "\".");
            }
            text(at + "/title", chapter.title(), MAX_TITLE, "title-required", "title-too-long", "El título del capítulo");
            if (chapter.subtitle() != null) {
                if (chapter.subtitle().isBlank()) {
                    add(at + "/subtitle", "subtitle-blank", "El subtítulo, si existe, no puede estar vacío.");
                } else if (chapter.subtitle().length() > MAX_TITLE) {
                    add(at + "/subtitle", "subtitle-too-long", "El subtítulo admite como máximo " + MAX_TITLE + " caracteres.");
                }
            }
            if (chapter.color() == null || !COLOR.matcher(chapter.color()).matches()) {
                add(at + "/color", "color-invalid", "El color debe ser hex de 6 dígitos, como #c2410c.");
            }
            List<StopDoc> stops = chapter.stops();
            if (stops == null || stops.isEmpty()) {
                add(at + "/stops", "stops-empty", "El capítulo necesita al menos una parada.");
                return;
            }
            for (int j = 0; j < stops.size(); j++) {
                stop(at + "/stops/" + j, stops.get(j));
            }
        }

        void stop(String at, StopDoc stop) {
            if (stop == null) {
                add(at, "stop-required", "La parada no puede ser nula.");
                return;
            }
            boolean first = stopCount++ == 0;

            if (stop.id() == null) {
                add(at + "/id", "stop-id-required", "La parada necesita un id (UUID).");
            } else if (!stopIds.add(stop.id())) {
                add(at + "/id", "stop-id-duplicate", "Hay más de una parada con el id \"" + stop.id() + "\".");
            }
            slug(at + "/slug", stop.slug());
            text(at + "/name", stop.name(), MAX_TITLE, "name-required", "name-too-long", "El nombre de la parada");
            text(at + "/title", stop.title(), MAX_TITLE, "title-required", "title-too-long", "El título de la parada");
            if (stop.country() == null || !COUNTRY.matcher(stop.country()).matches()) {
                add(at + "/country", "country-invalid", "El país debe ser un código ISO2 en mayúsculas.");
            }
            coords(at + "/coords", stop.coords());
            days(at, stop);
            if (stop.body() == null) {
                add(at + "/body", "body-required", "La parada necesita cuerpo (puede ser vacío).");
            } else if (stop.body().length() > MAX_BODY) {
                add(at + "/body", "body-too-long", "El cuerpo admite como máximo " + MAX_BODY + " caracteres.");
            }
            arrival(at, stop, first);
            photos(at + "/photos", stop.photos());
        }

        void text(String pointer, String value, int max, String requiredCode, String tooLongCode, String subject) {
            if (value == null || value.isBlank()) {
                add(pointer, requiredCode, subject + " no puede estar vacío.");
            } else if (value.length() > max) {
                add(pointer, tooLongCode, subject + " admite como máximo " + max + " caracteres.");
            }
        }

        void slug(String pointer, String slug) {
            if (slug == null || slug.isEmpty()) {
                add(pointer, "slug-required", "La parada necesita un slug.");
                return;
            }
            if (slug.length() > MAX_SLUG || !SLUG.matcher(slug).matches()) {
                add(pointer, "slug-invalid",
                        "El slug usa minúsculas, números y guiones simples, con un máximo de " + MAX_SLUG + " caracteres.");
            }
            if (!slugs.add(slug)) {
                add(pointer, "slug-duplicate", "Hay más de una parada con el slug \"" + slug + "\".");
            }
        }

        /** Un par {@code [lng, lat]}. */
        void coords(String pointer, List<Double> coords) {
            if (coords == null || coords.size() != 2 || coords.get(0) == null || coords.get(1) == null) {
                add(pointer, "coords-invalid", "Las coordenadas deben ser un par [lng, lat].");
                return;
            }
            double lng = coords.get(0);
            double lat = coords.get(1);
            if (!(lng >= -180 && lng <= 180)) {
                add(pointer + "/0", "coords-out-of-range", "La longitud debe estar entre -180 y 180.");
            }
            if (!(lat >= -90 && lat <= 90)) {
                add(pointer + "/1", "coords-out-of-range", "La latitud debe estar entre -90 y 90.");
            }
        }

        void days(String at, StopDoc stop) {
            boolean startOk = stop.dayStart() != null && stop.dayStart() >= 1 && stop.dayStart() <= MAX_DAY;
            if (!startOk) {
                add(at + "/dayStart", "day-out-of-range", "El día de inicio debe estar entre 1 y " + MAX_DAY + ".");
            }
            Integer end = stop.dayEnd();
            if (end == null) {
                return;
            }
            if (end < 1 || end > MAX_DAY) {
                add(at + "/dayEnd", "day-out-of-range", "El día de fin debe estar entre 1 y " + MAX_DAY + ".");
            } else if (startOk && stop.dayStart() > end) {
                add(at + "/dayEnd", "day-end-before-day-start", "dayStart debe ser anterior o igual a dayEnd.");
            }
        }

        void arrival(String at, StopDoc stop, boolean first) {
            List<List<Double>> via = stop.arrivalVia() == null ? List.of() : stop.arrivalVia();
            if (first) {
                if (stop.arrivalMode() != null) {
                    add(at + "/arrivalMode", "arrival-mode-forbidden",
                            "La primera parada no tiene llegada: no se llega desde ninguna parte.");
                }
                if (!via.isEmpty()) {
                    add(at + "/arrivalVia", "arrival-via-forbidden",
                            "La primera parada no tiene llegada, así que tampoco puntos de paso.");
                }
                return;
            }
            if (stop.arrivalMode() == null) {
                add(at + "/arrivalMode", "arrival-mode-required",
                        "Todas las paradas menos la primera necesitan arrivalMode.");
            }
            if (via.size() > MAX_ARRIVAL_VIA) {
                add(at + "/arrivalVia", "too-many-arrival-via",
                        "La llegada admite como máximo " + MAX_ARRIVAL_VIA + " puntos de paso.");
                return;
            }
            for (int k = 0; k < via.size(); k++) {
                coords(at + "/arrivalVia/" + k, via.get(k));
            }
        }

        void photos(String at, List<PhotoDoc> photos) {
            if (photos == null) {
                return;
            }
            if (photos.size() > MAX_PHOTOS_PER_STOP) {
                add(at, "too-many-photos", "Una parada admite como máximo " + MAX_PHOTOS_PER_STOP + " fotos.");
                return;
            }
            for (int i = 0; i < photos.size(); i++) {
                photo(at + "/" + i, photos.get(i));
            }
        }

        void photo(String at, PhotoDoc photo) {
            if (photo == null) {
                add(at, "photo-required", "La foto no puede ser nula.");
                return;
            }
            if (photo.src() == null || photo.src().isEmpty()) {
                add(at + "/src", "photo-src-required", "La foto necesita src.");
            } else if (photo.src().length() > MAX_SRC) {
                add(at + "/src", "photo-src-too-long", "El src admite como máximo " + MAX_SRC + " caracteres.");
            }
            if (photo.caption() != null) {
                if (photo.caption().isBlank()) {
                    add(at + "/caption", "photo-caption-blank", "El pie de foto, si existe, no puede estar vacío.");
                } else if (photo.caption().length() > MAX_CAPTION) {
                    add(at + "/caption", "photo-caption-too-long",
                            "El pie de foto admite como máximo " + MAX_CAPTION + " caracteres.");
                }
            }
            if (photo.date() != null && !isIsoDate(photo.date())) {
                add(at + "/date", "photo-date-invalid", "La fecha de la foto debe ser YYYY-MM-DD.");
            }
            if (photo.width() == null || photo.width() < 1) {
                add(at + "/width", "photo-width-invalid", "El ancho debe ser un entero positivo.");
            }
            if (photo.height() == null || photo.height() < 1) {
                add(at + "/height", "photo-height-invalid", "El alto debe ser un entero positivo.");
            }
            if (photo.focus() != null && !FOCUS.matcher(photo.focus()).matches()) {
                add(at + "/focus", "photo-focus-invalid", "El encuadre debe ser \"x% y%\", de 0 a 100.");
            }
        }

        static boolean isIsoDate(String value) {
            try {
                LocalDate.parse(value);
                return true;
            } catch (DateTimeParseException e) {
                return false;
            }
        }
    }
}
