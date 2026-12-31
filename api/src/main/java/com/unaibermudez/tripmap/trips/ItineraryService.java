package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.trips.ItineraryDocument.ChapterDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.PhotoDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.StopDoc;
import jakarta.persistence.EntityManager;
import java.net.URI;
import java.sql.Types;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.Geometry;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.locationtech.jts.io.WKBWriter;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.ErrorResponseException;
import tools.jackson.databind.json.JsonMapper;

/**
 * El itinerario como documento: se lee entero y se sustituye entero, pero se
 * aplica por ids estables. Una parada que sigue en el documento se actualiza
 * en su fila (mismo id), así que conserva su tramo calculado si su llegada no
 * ha cambiado.
 *
 * <p>Las paradas y los capítulos se escriben con SQL y no con las colecciones
 * de JPA: mover una parada de capítulo con {@code orphanRemoval} la borraría,
 * y el orden de las sentencias tiene que ser el de abajo. Los UNIQUE de
 * posición y de slug son diferibles, así que reordenar no choca a mitad.
 */
@Service
@Transactional
class ItineraryService {

    /** El documento guardado y la versión del viaje, que va en el ETag. */
    record Saved(ItineraryDocument document, long version) {
    }

    /** {@code omittedPhotos}, cuántas fotos de la copia no se han podido volver a colocar. */
    record Restored(long version, int omittedPhotos) {
    }

    static final URI WRITE_CONFLICT = URI.create("urn:tripmap:problem:itinerary-write-conflict");

    private static final GeometryFactory WGS84 = new GeometryFactory(new PrecisionModel(), 4326);

    private static final String UPSERT_CHAPTER = """
            INSERT INTO chapter (id, trip_id, position, title, subtitle, color)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET position = EXCLUDED.position, title = EXCLUDED.title,
                subtitle = EXCLUDED.subtitle, color = EXCLUDED.color
            WHERE chapter.trip_id = EXCLUDED.trip_id""";

    private static final int[] CHAPTER_TYPES = {Types.OTHER, Types.OTHER, Types.INTEGER, Types.VARCHAR,
            Types.VARCHAR, Types.VARCHAR};

    private static final String UPSERT_STOP = """
            INSERT INTO stop (id, trip_id, chapter_id, position, slug, name, title, country, point, day_start,
                day_end, body, arrival_mode, arrival_via, photos)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::geography, ?, ?, ?, ?, ?::geography, ?::jsonb)
            ON CONFLICT (id) DO UPDATE SET chapter_id = EXCLUDED.chapter_id, position = EXCLUDED.position,
                slug = EXCLUDED.slug, name = EXCLUDED.name, title = EXCLUDED.title, country = EXCLUDED.country,
                point = EXCLUDED.point, day_start = EXCLUDED.day_start, day_end = EXCLUDED.day_end,
                body = EXCLUDED.body, arrival_mode = EXCLUDED.arrival_mode, arrival_via = EXCLUDED.arrival_via,
                photos = EXCLUDED.photos
            WHERE stop.trip_id = EXCLUDED.trip_id""";

    private static final int[] STOP_TYPES = {Types.OTHER, Types.OTHER, Types.OTHER, Types.INTEGER, Types.VARCHAR,
            Types.VARCHAR, Types.VARCHAR, Types.VARCHAR, Types.VARCHAR, Types.INTEGER, Types.INTEGER, Types.VARCHAR,
            Types.VARCHAR, Types.VARCHAR, Types.VARCHAR};

    private final TripRepository trips;
    private final TripAccessPolicy policy;
    private final ItineraryValidator validator;
    private final JdbcTemplate jdbc;
    private final EntityManager entityManager;
    private final JsonMapper json;
    private final RoadRoutes roads;
    private final PhotoAccess photoAccess;
    private final TripBackups backups;

    ItineraryService(TripRepository trips, TripAccessPolicy policy, ItineraryValidator validator, JdbcTemplate jdbc,
            EntityManager entityManager, JsonMapper json,
            RoadRoutes roads, PhotoAccess photoAccess, TripBackups backups) {
        this.backups = backups;
        this.photoAccess = photoAccess;
        this.roads = roads;
        this.trips = trips;
        this.policy = policy;
        this.validator = validator;
        this.jdbc = jdbc;
        this.entityManager = entityManager;
        this.json = json;
    }

    @Transactional(readOnly = true)
    Saved get(UUID tripId) {
        Trip trip = policy.requireReadable(tripId);
        return new Saved(ItineraryDocument.of(trip), trip.getVersion());
    }

    /**
     * Sustituye el itinerario. El orden de las comprobaciones es el del PATCH
     * de metadatos: autorización (404/403), versión (428/412) y documento (422).
     */
    Saved replace(UUID tripId, String ifMatch, ItineraryDocument received) {
        ItineraryDocument document = received == null ? null : received.mapPhotoSrc(PhotoReferences::stored);
        Trip trip = policy.requireEditable(tripId);
        TripService.requireVersion(ifMatch, trip.getVersion());
        validator.requireValid(document);
        List<ItineraryViolation> foreign = foreignIds(tripId, document);
        Map<UUID, String> newPhotos = newPhotos(tripId, document);
        PhotoAccess.Placement placement = photoAccess.placementIn(tripId, newPhotos.keySet());
        foreign.addAll(photosNotFound(placement.forbidden(), newPhotos));
        if (!foreign.isEmpty()) {
            throw new ItineraryValidationException(foreign);
        }

        // Lo primero que se escribe es el viaje: si otra petición con la misma
        // versión ya lo cambió, el UPDATE espera a su commit, no encuentra la
        // versión y esta acaba en 412 sin haber tocado capítulos ni paradas.
        trip.touch();
        trips.saveAndFlush(trip);
        // Con sus filas bloqueadas, el barrido no borra una foto que este guardado vuelve a colocar.
        List<ItineraryViolation> swept = photosNotFound(photoAccess.lockAndFindGone(placement.known()), newPhotos);
        if (!swept.isEmpty()) {
            throw new ItineraryValidationException(swept);
        }

        return write(tripId, document);
    }

    /**
     * Vuelve a poner una ruta que ya estuvo guardada en este viaje, que quien llama tiene bloqueado. Lo que haya
     * dejado de valer desde entonces no la bloquea: las fotos que faltan se omiten y una parada cuyo id se quedó otro
     * viaje recibe uno nuevo. Puede no tener capítulos, como un viaje recién creado.
     */
    Restored restore(UUID tripId, ItineraryDocument backup) {
        Trip trip = policy.requireEditable(tripId);
        Set<UUID> missing = photoAccess.missingFor(tripId, newPhotos(tripId, backup).keySet());
        Set<UUID> taken = takenStopIds(tripId, backup);
        AtomicInteger omitted = new AtomicInteger();
        ItineraryDocument document = new ItineraryDocument(backup.chapters().stream()
                .map(chapter -> new ChapterDoc(chapter.id(), chapter.title(), chapter.subtitle(), chapter.color(),
                        chapter.stops().stream().map(stop -> {
                            List<PhotoDoc> photos = stop.photos().stream().filter(photo -> PhotoReferences
                                    .idOf(photo.src()).filter(missing::contains).isEmpty()).toList();
                            omitted.addAndGet(stop.photos().size() - photos.size());
                            return OwnedTrips.with(stop, taken.contains(stop.id()) ? UUID.randomUUID() : stop.id(),
                                    stop.slug(), photos);
                        }).toList()))
                .toList());
        if (!document.chapters().isEmpty()) {
            validator.requireValid(document);
        }
        trip.touch();
        trips.saveAndFlush(trip);
        return new Restored(write(tripId, document).version(), omitted.get());
    }

    /** Con la versión ya subida. Lo escribe la persona; si es un asistente, {@link OwnedTrips} lo marca después. */
    private Saved write(UUID tripId, ItineraryDocument document) {
        apply(tripId, document);
        backups.markWrittenBy(tripId, false);

        entityManager.clear();
        Trip saved = trips.findById(tripId).orElseThrow();
        roads.enqueueMissing(saved);
        return new Saved(ItineraryDocument.of(saved), saved.getVersion());
    }

    private Set<UUID> takenStopIds(UUID tripId, ItineraryDocument document) {
        String[] stopIds = document.chapters().stream()
                .flatMap(chapter -> chapter.stops().stream())
                .map(stop -> stop.id().toString())
                .toArray(String[]::new);
        return new HashSet<>(jdbc.queryForList(
                "SELECT id FROM stop WHERE id = ANY (?::uuid[]) AND trip_id <> ?", UUID.class, stopIds, tripId));
    }

    /**
     * Un capítulo con id tiene que ser de este viaje (los nuevos van sin id) y
     * una parada no puede llevar el id de una parada de otro viaje.
     */
    private List<ItineraryViolation> foreignIds(UUID tripId, ItineraryDocument document) {
        Set<UUID> chapters = new HashSet<>(
                jdbc.queryForList("SELECT id FROM chapter WHERE trip_id = ?", UUID.class, tripId));
        Set<UUID> taken = takenStopIds(tripId, document);

        List<ItineraryViolation> violations = new ArrayList<>();
        for (int i = 0; i < document.chapters().size(); i++) {
            ChapterDoc chapter = document.chapters().get(i);
            String at = "/chapters/" + i;
            if (chapter.id() != null && !chapters.contains(chapter.id())) {
                violations.add(new ItineraryViolation(at + "/id", "chapter-not-found",
                        "Este viaje no tiene un capítulo con el id \"" + chapter.id()
                                + "\". Un capítulo nuevo va sin id."));
            }
            for (int j = 0; j < chapter.stops().size(); j++) {
                UUID stopId = chapter.stops().get(j).id();
                if (taken.contains(stopId)) {
                    violations.add(new ItineraryViolation(at + "/stops/" + j + "/id", "stop-id-taken",
                            "El id \"" + stopId + "\" es de una parada de otro viaje."));
                }
            }
        }
        return violations;
    }

    /**
     * Las fotos del documento que no estaban en el viaje, con el puntero de su {@code src}. Las que ya estaban
     * siempre valen; de las nuevas decide {@link PhotoAccess}.
     */
    private Map<UUID, String> newPhotos(UUID tripId, ItineraryDocument document) {
        Map<UUID, String> pointers = new HashMap<>();
        for (int i = 0; i < document.chapters().size(); i++) {
            List<StopDoc> stops = document.chapters().get(i).stops();
            for (int j = 0; j < stops.size(); j++) {
                List<PhotoDoc> photos = stops.get(j).photos() == null ? List.of() : stops.get(j).photos();
                for (int k = 0; k < photos.size(); k++) {
                    String at = "/chapters/" + i + "/stops/" + j + "/photos/" + k + "/src";
                    PhotoReferences.idOf(photos.get(k).src()).ifPresent(id -> pointers.putIfAbsent(id, at));
                }
            }
        }
        if (pointers.isEmpty()) {
            return pointers;
        }
        jdbc.queryForList("""
                SELECT DISTINCT p->>'src' FROM stop s, jsonb_array_elements(s.photos) AS p WHERE s.trip_id = ?""",
                String.class, tripId).forEach(src -> PhotoReferences.idOf(src).ifPresent(pointers::remove));
        return pointers;
    }

    private static List<ItineraryViolation> photosNotFound(Set<UUID> photoIds, Map<UUID, String> pointers) {
        return photoIds.stream().map(pointers::get).sorted()
                .map(at -> new ItineraryViolation(at, "photo-not-found", "Esa foto no existe o no la puedes usar."))
                .toList();
    }

    private void apply(UUID tripId, ItineraryDocument document) {
        Map<UUID, String> segmentHashes = new HashMap<>();
        jdbc.query("""
                SELECT rs.stop_id, rs.input_hash FROM route_segment rs JOIN stop s ON s.id = rs.stop_id
                WHERE s.trip_id = ?""",
                row -> {
                    segmentHashes.put(row.getObject(1, UUID.class), row.getString(2));
                }, tripId);

        List<Object[]> chapterRows = new ArrayList<>();
        List<Object[]> stopRows = new ArrayList<>();
        List<String> chapterIds = new ArrayList<>();
        List<String> stopIds = new ArrayList<>();
        Set<UUID> validSegments = new HashSet<>();
        StopDoc previous = null;
        int stopPosition = 0;
        for (int i = 0; i < document.chapters().size(); i++) {
            ChapterDoc chapter = document.chapters().get(i);
            UUID chapterId = chapter.id() != null ? chapter.id() : UUID.randomUUID();
            chapterIds.add(chapterId.toString());
            chapterRows.add(new Object[] {chapterId, tripId, i, chapter.title(), chapter.subtitle(),
                    chapter.color()});
            for (StopDoc stop : chapter.stops()) {
                stopIds.add(stop.id().toString());
                stopRows.add(stopRow(tripId, chapterId, stopPosition++, stop));
                // El tramo sigue valiendo si su entrada (extremos, modo y puntos de paso) no ha cambiado.
                if (previous != null
                        && RouteSegment.inputHash(previous, stop).equals(segmentHashes.get(stop.id()))) {
                    validSegments.add(stop.id());
                }
                previous = stop;
            }
        }

        // Primero se borran las paradas que ya no están (sus tramos caen en cascada)
        // y al final los capítulos vacíos, cuando sus paradas ya se han movido.
        jdbc.update("DELETE FROM stop WHERE trip_id = ? AND NOT (id = ANY (?::uuid[]))", tripId,
                stopIds.toArray(String[]::new));
        requireWritten(jdbc.batchUpdate(UPSERT_CHAPTER, chapterRows, CHAPTER_TYPES), chapterRows.size(), "capítulo");
        requireWritten(jdbc.batchUpdate(UPSERT_STOP, stopRows, STOP_TYPES), stopRows.size(), "parada");
        jdbc.update("DELETE FROM chapter WHERE trip_id = ? AND NOT (id = ANY (?::uuid[]))", tripId,
                chapterIds.toArray(String[]::new));

        // Lo que se borra aquí lo vuelve a pedir RoadRoutes; mientras, el cliente dibuja el spline.
        String[] stale = segmentHashes.keySet().stream()
                .filter(stopId -> !validSegments.contains(stopId))
                .map(UUID::toString)
                .toArray(String[]::new);
        if (stale.length > 0) {
            jdbc.update("DELETE FROM route_segment WHERE stop_id = ANY (?::uuid[])", (Object) stale);
        }
    }

    /**
     * El {@code WHERE} de los upsert deja sin escribir una fila cuyo id ya es de otro viaje (otra
     * petición se lo llevó entre la comprobación y la escritura): sale 0 filas, sin error. Se
     * deshace todo con un 409 en vez de guardar el itinerario a medias.
     */
    static void requireWritten(int[] counts, int expected, String what) {
        boolean complete = counts.length == expected;
        for (int count : counts) {
            // SUCCESS_NO_INFO (-2) es un éxito que el driver no cuenta; 0 es una fila sin escribir.
            complete &= count != 0;
        }
        if (!complete) {
            ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                    "No se ha podido guardar una " + what + ": otra petición la ha tocado a la vez. "
                            + "Vuelve a cargar el viaje y prueba de nuevo.");
            problem.setType(WRITE_CONFLICT);
            problem.setTitle("Conflicto al guardar el viaje");
            throw new ErrorResponseException(HttpStatus.CONFLICT, problem, null);
        }
    }

    private Object[] stopRow(UUID tripId, UUID chapterId, int position, StopDoc stop) {
        List<List<Double>> via = stop.arrivalVia() == null ? List.of() : stop.arrivalVia();
        String arrivalVia = via.isEmpty() ? null
                : ewkb(WGS84.createMultiPoint(via.stream().map(ItineraryService::point).toArray(Point[]::new)));
        return new Object[] {stop.id(), tripId, chapterId, position, stop.slug(), stop.name(), stop.title(),
                stop.country(), ewkb(point(stop.coords())), stop.dayStart(), stop.dayEnd(), stop.body(),
                stop.arrivalMode() == null ? null : stop.arrivalMode().name(), arrivalVia,
                json.writeValueAsString(stop.photos() == null ? List.of() : stop.photos())};
    }

    private static Point point(List<Double> lngLat) {
        return WGS84.createPoint(new Coordinate(lngLat.get(0), lngLat.get(1)));
    }

    /** EWKB en hexadecimal: PostGIS lo acepta como texto y no pierde precisión, a diferencia del WKT. */
    private static String ewkb(Geometry geometry) {
        return WKBWriter.toHex(new WKBWriter(2, true).write(geometry));
    }
}
