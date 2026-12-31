package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.trips.ItineraryDocument.ChapterDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.PhotoDoc;
import com.unaibermudez.tripmap.trips.ItineraryDocument.StopDoc;
import jakarta.validation.Validator;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.ToLongFunction;
import java.util.function.UnaryOperator;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;

/**
 * Los viajes de la propia cuenta, para el módulo {@code mcp}. Es su única entrada a {@code trips}, y
 * todo lo que recibe el id de un viaje pasa por {@link TripAccessPolicy#requireOwned}.
 *
 * <p>Las reglas y el guardado son los de la web ({@link TripService} e {@link ItineraryService}). Aquí solo se
 * añade lo propio de un asistente: qué viaje puede tocar, la versión y que las fotos no pasan por él.
 */
@Service
public class OwnedTrips {

    static final String SEEN_BY_OTHERS = "Este viaje es público o tiene enlaces compartidos: cambiarlo es publicar, "
            + "y esta conexión no tiene ese permiso. La persona puede editarlo en TripMap, dejarlo privado y sin "
            + "enlaces, o volver a conectar TripMap en su asistente marcando el permiso de publicar.";

    private static final int PAGE_SIZE = 20;
    /** Lo único que cambia {@link #update}: ni la visibilidad ni los destacados, que también admite el PATCH. */
    private static final Set<String> EDITABLE = Set.of("title", "description", "startDate");

    public record Entry(UUID id, String title, LocalDate startDate, Integer days, Trip.Visibility visibility) {
    }

    public record Listing(List<Entry> trips, int page, int totalPages, long totalTrips) {
    }

    /** {@code version}, la misma del {@code ETag}. */
    public record Details(UUID id, String title, String description, LocalDate startDate, Trip.Visibility visibility,
            long version, ItineraryDocument itinerary) {
    }

    public record Created(UUID id, long version) {
    }

    /**
     * {@code slug}, el de su página pública. {@code activeLinks}, si tiene enlaces vigentes: los de un viaje privado
     * no abren, pero vuelven a abrir en cuanto deja de serlo.
     */
    public record Shown(long version, Trip.Visibility visibility, String slug, boolean activeLinks) {
    }

    private final TripRepository trips;
    private final TripAccessPolicy policy;
    private final TripService metadata;
    private final ItineraryService itinerary;
    private final TripTrash trash;
    private final TripLinks links;
    private final TripBackups backups;
    private final JdbcTemplate jdbc;
    private final Validator validator;

    OwnedTrips(TripRepository trips, TripAccessPolicy policy, TripService metadata, ItineraryService itinerary,
            TripTrash trash, TripLinks links, TripBackups backups, JdbcTemplate jdbc, Validator validator) {
        this.backups = backups;
        this.trips = trips;
        this.policy = policy;
        this.metadata = metadata;
        this.itinerary = itinerary;
        this.trash = trash;
        this.links = links;
        this.jdbc = jdbc;
        this.validator = validator;
    }

    @Transactional(readOnly = true)
    public Listing list(int page) {
        Page<TripRepository.TripRow> rows =
                trips.findSummariesByOwner(CurrentUser.id(), PageRequest.of(page, PAGE_SIZE));
        return new Listing(rows.map(row -> new Entry(row.id(), row.title(), row.startDate(), row.days(),
                row.visibility())).getContent(), page, rows.getTotalPages(), rows.getTotalElements());
    }

    @Transactional(readOnly = true)
    public Details get(UUID tripId) {
        Trip trip = policy.requireOwned(tripId);
        return new Details(trip.getId(), trip.getTitle(), trip.getDescription(), trip.getStartDate(),
                trip.getVisibility(), trip.getVersion(), ItineraryDocument.of(trip));
    }

    /** Siempre privado. Sin transacción, porque {@link TripService#retryingSlug} abre la suya en cada intento. */
    public Created create(String title, String description, LocalDate startDate) {
        var request = new TripService.CreateTripRequest(title, description, startDate, Trip.Visibility.PRIVATE);
        List<ItineraryViolation> errors = validator.validate(request).stream()
                .map(error -> new ItineraryViolation("/" + error.getPropertyPath(), "invalid", error.getMessage()))
                .toList();
        if (!errors.isEmpty()) {
            throw TripService.invalid(errors);
        }
        TripService.TripDetails trip = metadata.retryingSlug(() -> {
            TripService.TripDetails inserted = metadata.insert(request);
            backups.markWrittenBy(inserted.id(), true);
            return inserted;
        });
        return new Created(trip.id(), trip.version());
    }

    /** {@code patch}, como el del PATCH de la web pero solo con los campos {@link #EDITABLE}. */
    @Transactional
    public long update(UUID tripId, long version, JsonNode patch, boolean mayPublish) {
        return write(tripId, version, mayPublish, trip -> {
            if (!EDITABLE.containsAll(patch.propertyNames())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Solo se pueden cambiar " + EDITABLE);
            }
            return metadata.apply(tripId, TripService.etag(version), patch).version();
        });
    }

    /**
     * Sustituye la ruta. Una parada nueva va sin id, y sin slug si se quiere que salga del nombre. Las fotos que
     * traiga el documento se ignoran: cada parada conserva las suyas, y quitar una que tenga no se permite.
     */
    @Transactional
    public long replaceItinerary(UUID tripId, long version, ItineraryDocument received, boolean mayPublish) {
        return write(tripId, version, mayPublish, trip -> itinerary
                .replace(tripId, TripService.etag(version), withStoredPhotos(trip, received)).version());
    }

    private static ItineraryDocument withStoredPhotos(Trip trip, ItineraryDocument received) {
        Map<UUID, StopDoc> removed = new HashMap<>();
        ItineraryDocument.of(trip).chapters()
                .forEach(chapter -> chapter.stops().forEach(stop -> removed.put(stop.id(), stop)));
        Map<UUID, StopDoc> stored = Map.copyOf(removed);

        Set<String> slugs = new HashSet<>();
        received.chapters().forEach(chapter -> chapter.stops().forEach(stop -> {
            StopDoc before = stop.id() == null ? null : stored.get(stop.id());
            slugs.add(stop.slug() != null || before == null ? stop.slug() : before.slug());
        }));
        List<ItineraryViolation> unknown = new ArrayList<>();
        List<ChapterDoc> chapters = new ArrayList<>();
        for (ChapterDoc chapter : received.chapters()) {
            List<StopDoc> stops = new ArrayList<>();
            for (StopDoc stop : chapter.stops()) {
                StopDoc before = stop.id() == null ? null : stored.get(stop.id());
                if (stop.id() != null && before == null) {
                    unknown.add(new ItineraryViolation("/chapters/" + chapters.size() + "/stops/" + stops.size()
                            + "/id", "stop-not-found", "Este viaje no tiene esa parada. Una parada nueva va sin id."));
                }
                String slug = stop.slug();
                if (slug == null) {
                    slug = before != null ? before.slug() : ItineraryStops.uniqueSlug(slugs, stop.name());
                    slugs.add(slug);
                }
                stops.add(with(stop, before == null ? UUID.randomUUID() : before.id(), slug,
                        before == null ? List.of() : before.photos()));
                removed.remove(stop.id());
            }
            chapters.add(new ChapterDoc(chapter.id(), chapter.title(), chapter.subtitle(), chapter.color(), stops));
        }
        if (!unknown.isEmpty()) {
            throw new ItineraryValidationException(unknown);
        }
        List<UUID> withPhotos = removed.values().stream().filter(stop -> !stop.photos().isEmpty())
                .map(StopDoc::id).toList();
        if (!withPhotos.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "No se ha guardado nada: faltan paradas que tienen "
                    + "fotos, y se perderían. Inclúyelas con su id, o que la persona las quite en TripMap. Son "
                    + withPhotos);
        }
        return new ItineraryDocument(chapters);
    }

    /** Cambia una parada y guarda la ruta entera. {@code change} no puede tocar ni su id ni sus fotos. */
    @Transactional
    public long updateStop(UUID tripId, long version, UUID stopId, UnaryOperator<StopDoc> change, boolean mayPublish) {
        return write(tripId, version, mayPublish, trip -> itinerary
                .replace(tripId, TripService.etag(version), withStop(trip, stopId, change)).version());
    }

    private static ItineraryDocument withStop(Trip trip, UUID stopId, UnaryOperator<StopDoc> change) {
        List<ChapterDoc> chapters = ItineraryDocument.of(trip).chapters();
        if (chapters.stream().noneMatch(chapter -> chapter.stops().stream().anyMatch(s -> s.id().equals(stopId)))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Parada no encontrada");
        }
        return new ItineraryDocument(chapters.stream()
                .map(chapter -> new ChapterDoc(chapter.id(), chapter.title(), chapter.subtitle(), chapter.color(),
                        chapter.stops().stream().map(stop -> {
                            if (!stop.id().equals(stopId)) {
                                return stop;
                            }
                            StopDoc after = change.apply(stop);
                            return with(after, stop.id(), after.slug(), stop.photos());
                        }).toList()))
                .toList());
    }

    /** Quien llama ya ha comprobado que la conexión puede publicar. Sin transacción, como {@link #create}. */
    public Shown setVisibility(UUID tripId, long version, Trip.Visibility visibility) {
        JsonNode patch = JsonNodeFactory.instance.objectNode().put("visibility", visibility.name());
        TripService.TripDetails trip = metadata.retryingSlug(() -> {
            requireVersion(lockOwned(tripId), version);
            return metadata.apply(tripId, TripService.etag(version), patch);
        });
        return new Shown(trip.version(), trip.visibility(), trip.slug(), links.anyActive(tripId));
    }

    /** A la papelera, también si otros lo ven. Devuelve hasta cuándo se puede recuperar. */
    public Instant trash(UUID tripId, long version) {
        return trash.trashOwned(tripId, version);
    }

    /**
     * El viaje propio, bloqueado hasta el final de la transacción: lo que se comprueba aquí sigue siendo verdad al
     * escribir. Tiene que ser FOR UPDATE, que es lo que hace esperar también a un enlace nuevo, por su clave ajena.
     * La cuenta va antes, como en {@link TripTrash}, y se mira si sigue activa ya bloqueada: quien esperaba aquí
     * mientras la desactivaban ({@link DisabledAccountTrips}) volvería a publicar lo que se acaba de retirar.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    Trip lockOwned(UUID tripId) {
        UUID owner = CurrentUser.id();
        if (jdbc.queryForList("SELECT disabled_at IS NULL FROM app_user WHERE id = ? FOR KEY SHARE", Boolean.class,
                owner).contains(false)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Esta cuenta está desactivada");
        }
        jdbc.queryForList("SELECT id FROM trip WHERE id = ? AND owner_id = ? FOR UPDATE", tripId, owner);
        return policy.requireOwned(tripId);
    }

    /**
     * Todo lo que cambia el contenido de un viaje pasa por aquí: comprueba que se puede, guarda antes la copia de lo
     * que escribió la persona y apunta que lo último es del asistente. {@code change} devuelve la versión nueva.
     */
    private long write(UUID tripId, long version, boolean mayPublish, ToLongFunction<Trip> change) {
        Trip trip = lockOwned(tripId);
        if (!mayPublish && (trip.getVisibility() != Trip.Visibility.PRIVATE || links.anyActive(tripId))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, SEEN_BY_OTHERS);
        }
        requireVersion(trip, version);
        backups.keepBeforeAssistant(trip);
        long saved = change.applyAsLong(trip);
        backups.markWrittenBy(tripId, true);
        return saved;
    }

    static void requireVersion(Trip trip, long version) {
        if (trip.getVersion() != version) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "El viaje ha cambiado y no se ha guardado nada: va "
                    + "por la versión " + trip.getVersion() + ". Vuelve a leerlo antes de cambiarlo, para no pisar "
                    + "lo nuevo.");
        }
    }

    static StopDoc with(StopDoc stop, UUID id, String slug, List<PhotoDoc> photos) {
        return new StopDoc(id, slug, stop.name(), stop.title(), stop.country(), stop.coords(), stop.dayStart(),
                stop.dayEnd(), stop.body(), stop.arrivalMode(), stop.arrivalVia(), photos);
    }
}
