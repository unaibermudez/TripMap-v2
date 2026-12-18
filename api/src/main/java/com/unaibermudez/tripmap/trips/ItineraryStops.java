package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.trips.ItineraryDocument.ChapterDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.PhotoDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.StopDoc;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Añadir una parada al itinerario desde otro módulo (las propuestas de {@code ingest}). Se construye el
 * documento nuevo y se guarda con {@link ItineraryService#replace}, así que la autorización, el
 * {@code If-Match}, la validación y las rutas por carretera son las mismas que las del PUT.
 */
@Service
@Transactional
public class ItineraryStops {

    static final String DEFAULT_CHAPTER_TITLE = "Capítulo 1";
    static final String DEFAULT_CHAPTER_COLOR = "#c2410c";

    /**
     * La parada que se añade. {@code chapterId} nulo es el último capítulo (o uno nuevo si no hay); {@code
     * dayStart} nulo se calcula de {@code takenOn} y la fecha de inicio del viaje, o es el de la parada
     * anterior. Se coloca antes de la primera parada de {@code laterStops} que esté en el capítulo, o al final.
     */
    public record NewStop(String name, String country, double lat, double lng, UUID chapterId, Integer dayStart,
            Integer dayEnd, LocalDate takenOn, LocalDate lastTakenOn, List<UUID> laterStops, List<PhotoDoc> photos) {
    }

    public record Added(UUID stopId, ItineraryDocument document, String etag) {
    }

    public static final int MAX_PHOTOS = ItineraryValidator.MAX_PHOTOS_PER_STOP;

    private final TripRepository trips;
    private final TripAccessPolicy policy;
    private final ItineraryService itinerary;

    ItineraryStops(TripRepository trips, TripAccessPolicy policy, ItineraryService itinerary) {
        this.trips = trips;
        this.policy = policy;
        this.itinerary = itinerary;
    }

    /**
     * 404/403 si no se puede editar, 428/412 por la versión, 422 si la parada no cumple las reglas: sus errores
     * llevan el puntero del campo de {@link NewStop} ({@code /name}, {@code /lat}...), no el del documento.
     */
    public Added add(UUID tripId, String ifMatch, NewStop stop) {
        Trip trip = policy.requireEditable(tripId);
        TripService.requireVersion(ifMatch, trip.getVersion());
        List<ChapterDoc> chapters = new ArrayList<>(ItineraryDocument.of(trip).chapters());

        int chapterIndex;
        if (stop.chapterId() != null) {
            chapterIndex = indexOfChapter(chapters, stop.chapterId());
            if (chapterIndex < 0) {
                throw new ItineraryValidationException(List.of(new ItineraryViolation("/chapterId",
                        "chapter-not-found", "Este viaje no tiene un capítulo con el id \"" + stop.chapterId() + "\".")));
            }
        } else if (chapters.isEmpty()) {
            chapters.add(new ChapterDoc(null, DEFAULT_CHAPTER_TITLE, null, DEFAULT_CHAPTER_COLOR, List.of()));
            chapterIndex = 0;
        } else {
            chapterIndex = chapters.size() - 1;
        }
        ChapterDoc chapter = chapters.get(chapterIndex);
        List<StopDoc> stops = new ArrayList<>(chapter.stops());
        int at = stops.size();
        for (int i = 0; i < stops.size(); i++) {
            if (stop.laterStops().contains(stops.get(i).id())) {
                at = i;
                break;
            }
        }

        StopDoc previous = previousStop(chapters, chapterIndex, stops, at);
        boolean first = previous == null;
        int dayStart = stop.dayStart() != null ? stop.dayStart() : day(trip.getStartDate(), stop.takenOn(), previous);
        Integer dayEnd = stop.dayEnd();
        if (dayEnd == null && stop.dayStart() == null && trip.getStartDate() != null && stop.lastTakenOn() != null) {
            int last = (int) ChronoUnit.DAYS.between(trip.getStartDate(), stop.lastTakenOn()) + 1;
            dayEnd = last > dayStart && last <= ItineraryValidator.MAX_DAY ? last : null;
        }
        String country = stop.country() != null ? stop.country() : previous == null ? null : previous.country();
        UUID id = UUID.randomUUID();
        StopDoc added = new StopDoc(id, uniqueSlug(chapters, stop.name()), stop.name(), stop.name(), country,
                List.of(stop.lng(), stop.lat()), dayStart, dayEnd, "",
                first ? null : previous.arrivalMode() != null ? previous.arrivalMode() : Stop.TravelMode.CAR,
                List.of(), stop.photos().subList(0, Math.min(MAX_PHOTOS, stop.photos().size())));
        stops.add(at, added);
        chapters.set(chapterIndex, withStops(chapter, stops));
        if (first) {
            requireArrivalOnFormerFirst(chapters, id);
        }

        ItineraryService.Saved saved;
        try {
            saved = itinerary.replace(tripId, ifMatch, new ItineraryDocument(chapters));
        } catch (ItineraryValidationException e) {
            throw new ItineraryValidationException(relative(e.getViolations(), pointerOf(chapters, id)));
        } catch (OptimisticLockingFailureException e) {
            // Otro guardado confirmó entre la comprobación de If-Match y este: lo mismo que un ETag viejo.
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED, "El viaje ha cambiado desde que lo leíste");
        }
        return new Added(id, saved.document(), TripService.etag(saved.version()));
    }

    private static int indexOfChapter(List<ChapterDoc> chapters, UUID id) {
        for (int i = 0; i < chapters.size(); i++) {
            if (id.equals(chapters.get(i).id())) {
                return i;
            }
        }
        return -1;
    }

    /** La parada que queda justo antes de la nueva en el recorrido del viaje; nula si la nueva es la primera. */
    private static StopDoc previousStop(List<ChapterDoc> chapters, int chapterIndex, List<StopDoc> stops, int at) {
        if (at > 0) {
            return stops.get(at - 1);
        }
        for (int i = chapterIndex - 1; i >= 0; i--) {
            List<StopDoc> earlier = chapters.get(i).stops();
            if (!earlier.isEmpty()) {
                return earlier.getLast();
            }
        }
        return null;
    }

    private static int day(LocalDate startDate, LocalDate takenOn, StopDoc previous) {
        if (startDate != null && takenOn != null) {
            long day = ChronoUnit.DAYS.between(startDate, takenOn) + 1;
            if (day >= 1 && day <= ItineraryValidator.MAX_DAY) {
                return (int) day;
            }
        }
        if (previous == null) {
            return 1;
        }
        return previous.dayEnd() != null ? previous.dayEnd() : previous.dayStart();
    }

    /** La que era la primera parada del viaje ya no lo es: ahora necesita modo de llegada. */
    private static void requireArrivalOnFormerFirst(List<ChapterDoc> chapters, UUID added) {
        boolean seen = false;
        for (int i = 0; i < chapters.size(); i++) {
            List<StopDoc> stops = new ArrayList<>(chapters.get(i).stops());
            for (int j = 0; j < stops.size(); j++) {
                StopDoc stop = stops.get(j);
                if (stop.id().equals(added)) {
                    seen = true;
                } else if (seen) {
                    if (stop.arrivalMode() == null) {
                        stops.set(j, new StopDoc(stop.id(), stop.slug(), stop.name(), stop.title(), stop.country(),
                                stop.coords(), stop.dayStart(), stop.dayEnd(), stop.body(), Stop.TravelMode.CAR,
                                stop.arrivalVia(), stop.photos()));
                        chapters.set(i, withStops(chapters.get(i), stops));
                    }
                    return;
                }
            }
        }
    }

    private static ChapterDoc withStops(ChapterDoc chapter, List<StopDoc> stops) {
        return new ChapterDoc(chapter.id(), chapter.title(), chapter.subtitle(), chapter.color(), stops);
    }

    /** Del nombre, como el slug del viaje; si choca con otro del viaje, sufijo {@code -2}, {@code -3}... */
    private static String uniqueSlug(List<ChapterDoc> chapters, String name) {
        Set<String> taken = new HashSet<>();
        chapters.forEach(chapter -> chapter.stops().forEach(stop -> taken.add(stop.slug())));
        String base = TripService.slugify(name == null ? "" : name, "parada");
        base = base.length() > ItineraryValidator.MAX_SLUG - 10
                ? base.substring(0, ItineraryValidator.MAX_SLUG - 10).replaceAll("-$", "") : base;
        String slug = base;
        for (int n = 2; taken.contains(slug); n++) {
            slug = base + "-" + n;
        }
        return slug;
    }

    private static String pointerOf(List<ChapterDoc> chapters, UUID id) {
        for (int i = 0; i < chapters.size(); i++) {
            List<StopDoc> stops = chapters.get(i).stops();
            for (int j = 0; j < stops.size(); j++) {
                if (stops.get(j).id().equals(id)) {
                    return "/chapters/" + i + "/stops/" + j;
                }
            }
        }
        throw new IllegalStateException("La parada nueva no está en el documento");
    }

    /** Los errores de la parada nueva, con el puntero de su campo en {@link NewStop}; los demás, como vienen. */
    private static List<ItineraryViolation> relative(List<ItineraryViolation> violations, String prefix) {
        return violations.stream().map(v -> {
            if (!v.pointer().startsWith(prefix + "/")) {
                return v;
            }
            String field = v.pointer().substring(prefix.length());
            String pointer = switch (field) {
                case "/title", "/slug" -> "/name";
                case "/coords/0" -> "/lng";
                case "/coords/1" -> "/lat";
                default -> field.startsWith("/photos") ? "/photoIds" : field;
            };
            return new ItineraryViolation(pointer, v.code(), v.message());
        }).toList();
    }
}
