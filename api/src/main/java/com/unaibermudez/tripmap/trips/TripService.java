package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.platform.QuotaService;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.locationtech.jts.geom.LineString;
import org.locationtech.jts.geom.MultiPoint;
import org.locationtech.jts.geom.Point;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeType;

/**
 * «Mis viajes»: alta, lectura y cambio de metadatos. El borrado es de {@link TripTrash} y la autorización, de
 * {@link TripAccessPolicy}.
 */
@Service
@Transactional
class TripService {

    static final int MAX_TITLE = 200;
    static final int MAX_DESCRIPTION = 2000;
    static final int MAX_SLUG_BASE = 100;
    /** Intentos de alta ante un choque del slug con otra alta simultánea. */
    static final int MAX_SLUG_ATTEMPTS = 3;
    /** El título con el que la web crea un viaje antes de que nadie escriba nada. */
    static final String DEFAULT_TITLE = "Viaje sin título";
    /** El slug que sale de ese título, con su sufijo si lo lleva: el único que se rehace al cambiar el título. */
    private static final Pattern DEFAULT_SLUG = Pattern.compile(slugify(DEFAULT_TITLE) + "(-\\d+)?");
    /** Puntos del trazo de cada viaje en la lista: una miniatura no necesita más. */
    static final int MAX_TRACE_POINTS = 24;
    static final URI INVALID_REQUEST = URI.create("urn:tripmap:problem:invalid-request");

    @Schema(name = "CreateTripRequest")
    record CreateTripRequest(
            @Schema(requiredMode = RequiredMode.REQUIRED) @NotBlank @Size(max = MAX_TITLE) String title,
            @Size(max = MAX_DESCRIPTION) String description,
            @Schema(description = "Fecha del día 1.") LocalDate startDate,
            @Schema(requiredMode = RequiredMode.REQUIRED) @NotNull Trip.Visibility visibility) {
    }

    @Schema(name = "DuplicateTripRequest", description = "Copia un viaje como un viaje tuyo, privado y con fechas.")
    record DuplicateTripRequest(
            @Schema(requiredMode = RequiredMode.REQUIRED) @NotBlank @Size(max = MAX_TITLE) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "La fecha del día 1 del viaje nuevo.")
            @NotNull LocalDate startDate) {
    }

    /**
     * Solo documenta el cuerpo del PATCH (JSON Merge Patch, RFC 7396): un campo
     * ausente no cambia y {@code null} borra los que admiten vacío. El cuerpo
     * se lee como árbol para distinguir los dos casos.
     */
    @Schema(name = "TripPatch", description = "JSON Merge Patch de los metadatos. `featured`, solo administradores.")
    record TripPatch(
            @Schema(maxLength = MAX_TITLE) String title,
            @Schema(nullable = true, maxLength = MAX_DESCRIPTION) String description,
            @Schema(nullable = true) LocalDate startDate,
            Trip.Visibility visibility,
            Boolean featured) {
    }

    @Schema(name = "TripDetails", description = "Los metadatos de un viaje, sin su ruta.")
    record TripDetails(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) String slug,
            @Schema(requiredMode = RequiredMode.REQUIRED) String title,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) String description,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Si es una idea de viaje generada por TripMap.") boolean idea,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) LocalDate startDate,
            @Schema(requiredMode = RequiredMode.REQUIRED) Trip.Visibility visibility,
            @Schema(requiredMode = RequiredMode.REQUIRED) boolean featured,
            @Schema(requiredMode = RequiredMode.REQUIRED, description = "La misma que va en el ETag.") long version,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant createdAt,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant updatedAt,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Si quien pregunta puede editarlo (según TripAccessPolicy).") boolean canEdit,
            @Schema(requiredMode = RequiredMode.NOT_REQUIRED, nullable = true,
                    description = "Cuándo lo retiró un administrador; mientras tanto no se puede publicar. Un viaje "
                            + "retirado es privado, así que solo lo ven su dueño y los administradores.")
            Instant withdrawnAt) {

        static TripDetails of(Trip trip, boolean canEdit) {
            return new TripDetails(trip.getId(), trip.getSlug(), trip.getTitle(), trip.getDescription(),
                    trip.isIdea(), trip.getStartDate(), trip.getVisibility(), trip.isFeatured(), trip.getVersion(),
                    trip.getCreatedAt(), trip.getUpdatedAt(), canEdit, trip.getWithdrawnAt());
        }
    }

    @Schema(name = "TripPage")
    record TripPage(
            @Schema(requiredMode = RequiredMode.REQUIRED) List<TripSummary> items,
            @Schema(requiredMode = RequiredMode.REQUIRED) int page,
            @Schema(requiredMode = RequiredMode.REQUIRED) int size,
            @Schema(requiredMode = RequiredMode.REQUIRED) long totalItems) {
    }

    private final TripRepository trips;
    private final RouteSegmentRepository routeSegments;
    private final TripAccessPolicy policy;
    private final QuotaService quota;
    private final RoadRoutes roads;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final TripBackups backups;

    TripService(TripRepository trips, RouteSegmentRepository routeSegments, TripAccessPolicy policy,
            QuotaService quota, PlatformTransactionManager transactionManager, RoadRoutes roads,
            JdbcTemplate jdbc, TripBackups backups) {
        this.backups = backups;
        this.jdbc = jdbc;
        this.roads = roads;
        this.trips = trips;
        this.routeSegments = routeSegments;
        this.policy = policy;
        this.quota = quota;
        this.transactions = new TransactionTemplate(transactionManager);
    }

    @Transactional(readOnly = true)
    TripPage listMine(int page, int size) {
        Page<TripRepository.TripRow> result = trips.findSummariesByOwner(CurrentUser.id(), PageRequest.of(page, size));
        // Una sola consulta con las paradas de toda la página, no una por viaje.
        Map<UUID, List<TripRepository.StopPhotos>> stops = trips.findStopPhotosByTripIds(
                result.getContent().stream().map(TripRepository.TripRow::id).toList()).stream()
                .collect(Collectors.groupingBy(TripRepository.StopPhotos::tripId));
        List<TripSummary> items = result.getContent().stream().map(row -> {
            List<TripRepository.StopPhotos> own = stops.getOrDefault(row.id(), List.of());
            CatalogService.Cover cover = CatalogService.coverOf(own);
            return new TripSummary(row.id(), row.slug(), row.title(),
                    Trip.isIdea(row.kind(), CurrentUser.id()), row.visibility(), row.startDate(),
                    row.stopCount(), row.updatedAt(), row.version(), row.days(), (int) row.chapters(),
                    cover == null ? null : cover.src(), cover == null ? null : cover.width(),
                    cover == null ? null : cover.height(), cover == null ? null : cover.focus(),
                    CatalogService.trace(own.stream().map(TripRepository.StopPhotos::point).toList(),
                            MAX_TRACE_POINTS));
        }).toList();
        return new TripPage(items, page, size, result.getTotalElements());
    }

    /**
     * Sin transacción propia: cada intento va en la suya, porque un choque con el UNIQUE del slug
     * deja abortada la transacción de Postgres y no se puede seguir en ella.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    TripDetails create(CreateTripRequest request) {
        return retryingSlug(() -> insert(request));
    }

    /**
     * Copia un viaje legible como un viaje del usuario: privado, con su fecha de inicio y con
     * {@code source_trip_id}. De una idea de viaje se copia todo; de cualquier otro viaje, solo la ruta,
     * porque las fotos y el relato son de su autor (aunque copie el suyo). Los ids
     * de parada y de capítulo son nuevos; los tramos calculados se copian (su hash no depende de los ids).
     * Como en el alta, cada intento va en su transacción.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    TripDetails duplicate(UUID sourceId, DuplicateTripRequest request) {
        return retryingSlug(() -> copy(sourceId, request));
    }

    private TripDetails copy(UUID sourceId, DuplicateTripRequest request) {
        // El original se lee en varias consultas: con FOR SHARE nadie lo cambia entre ellas, porque todo lo que
        // toca su itinerario escribe o bloquea antes la fila del viaje. La cuenta va primero, como en su borrado.
        jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR KEY SHARE", CurrentUser.id());
        jdbc.queryForList("SELECT id FROM trip WHERE id = ? FOR SHARE", sourceId);
        Trip source = policy.requireReadable(sourceId);
        // De un viaje que no es una idea solo viaja lo que se copia sin mirar withTexts. Un campo nuevo no se copia
        // hasta que se añade aquí, y DuplicateTripApiTest falla hasta que se decide qué hacer con él.
        boolean withTexts = source.isIdea();
        quota.reserve(CurrentUser.id(), QuotaService.Resource.TRIPS, 1);

        String title = request.title().strip();
        Trip trip = new Trip(CurrentUser.id(), uniqueSlug(title), title, Trip.Kind.JOURNEY, Trip.Visibility.PRIVATE);
        if (withTexts) {
            trip.setDescription(source.getDescription());
        }
        trip.setStartDate(request.startDate());
        trip.setSourceTripId(source.getId());
        // Duplicar un viaje retirado no es un atajo para publicarlo.
        if (source.getOwnerId().equals(CurrentUser.id())) {
            trip.setWithdrawnAt(source.getWithdrawnAt());
        }

        Map<UUID, UUID> newStopIds = new HashMap<>();
        Set<String> newSlugs = new HashSet<>();
        for (Chapter chapter : source.getChapters()) {
            Chapter copied = trip.addChapter(chapter.getPosition(), chapter.getTitle(), chapter.getColor());
            if (withTexts) {
                copied.setSubtitle(chapter.getSubtitle());
            }
            for (Stop stop : chapter.getStops()) {
                UUID id = UUID.randomUUID();
                newStopIds.put(stop.getId(), id);
                // El título de una parada es relato («La primera noche, junto al río») y el slug lo elige el
                // autor, pero los dos son obligatorios: sin los textos, se sacan del nombre.
                String slug = withTexts ? stop.getSlug() : ItineraryStops.uniqueSlug(newSlugs, stop.getName());
                newSlugs.add(slug);
                Stop copiedStop = copied.addStop(id, stop.getPosition(), slug, stop.getName(),
                        withTexts ? stop.getTitle() : stop.getName(), stop.getCountry(),
                        (Point) stop.getPoint().copy(), stop.getDayStart());
                copiedStop.setDayEnd(stop.getDayEnd());
                if (withTexts) {
                    copiedStop.setBody(stop.getBody());
                    copiedStop.setPhotos(stop.getPhotos());
                }
                copiedStop.setArrival(stop.getArrivalMode(), stop.getArrivalVia() == null ? null
                        : (MultiPoint) stop.getArrivalVia().copy());
            }
        }
        trips.saveAndFlush(trip);

        Instant now = Instant.now();
        List<RouteSegment> segments = new ArrayList<>();
        for (RouteSegment segment : routeSegments.findByTripId(source.getId())) {
            RouteSegment copied = new RouteSegment(newStopIds.get(segment.getStopId()),
                    (LineString) segment.getGeometry().copy(), segment.getSource(), segment.getInputHash(), now);
            copied.setMetrics(segment.getDistanceM(), segment.getDurationS());
            segments.add(copied);
        }
        routeSegments.saveAll(segments);
        // El original puede no tener todavía algún tramo.
        roads.enqueueMissing(trip);
        return details(trip);
    }

    /** Un solo intento de alta, dentro de {@link #retryingSlug}. */
    @Transactional(propagation = Propagation.MANDATORY)
    TripDetails insert(CreateTripRequest request) {
        policy.requirePublishable(TripAccessPolicy.Viewer.current(), request.visibility(), false);
        String title = request.title().strip();
        quota.reserve(CurrentUser.id(), QuotaService.Resource.TRIPS, 1);
        Trip trip = new Trip(CurrentUser.id(), uniqueSlug(title), title, Trip.Kind.JOURNEY, request.visibility());
        trip.setDescription(blankToNull(request.description()));
        trip.setStartDate(request.startDate());
        return details(trips.saveAndFlush(trip));
    }

    private TripDetails details(Trip trip) {
        return TripDetails.of(trip, policy.canEdit(TripAccessPolicy.Viewer.current(), trip));
    }

    @Transactional(readOnly = true)
    TripDetails get(UUID id) {
        return details(policy.requireReadable(id));
    }

    /**
     * Aplica un JSON Merge Patch sobre los metadatos. El orden de las
     * comprobaciones importa: primero la autorización (404/403), después la
     * versión (428/412) y por último el cuerpo (400). Si publicar rehace el
     * slug y otro se lo queda a la vez, se repite como en {@link #create}.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    TripDetails update(UUID id, String ifMatch, JsonNode patch) {
        return retryingSlug(() -> apply(id, ifMatch, patch));
    }

    /** Hace {@code change} en su transacción y lo repite, en otra, si el slug nuevo choca con el de otro viaje. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    TripDetails retryingSlug(Supplier<TripDetails> change) {
        for (int attempt = 1; ; attempt++) {
            try {
                return transactions.execute(status -> change.get());
            } catch (DataIntegrityViolationException e) {
                if (attempt == MAX_SLUG_ATTEMPTS) {
                    throw e;
                }
            }
        }
    }

    /**
     * Un solo intento, en la transacción de quien llama. Sin cambiar la visibilidad basta: no se rehace el slug. Si
     * la cambia, va dentro de {@link #retryingSlug}.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    TripDetails apply(UUID id, String ifMatch, JsonNode patch) {
        Trip trip = policy.requireEditable(id);
        requireVersion(ifMatch, trip.getVersion());

        if (!patch.isObject()) {
            throw invalid(List.of(new ItineraryViolation("", "type", "El cuerpo tiene que ser un objeto JSON.")));
        }
        if (patch.has("featured") && !policy.canFeature(TripAccessPolicy.Viewer.current())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Solo un administrador puede destacar un viaje");
        }
        List<ItineraryViolation> errors = new ArrayList<>();
        List<Consumer<Trip>> changes = new ArrayList<>();
        Trip.Visibility visibility = trip.getVisibility();
        String renamed = null;
        for (Map.Entry<String, JsonNode> field : patch.properties()) {
            String pointer = "/" + field.getKey();
            JsonNode value = field.getValue();
            switch (field.getKey()) {
                case "title" -> {
                    String title = requiredString(value, pointer, errors);
                    if (title != null) {
                        title = title.strip();
                        if (title.isEmpty()) {
                            errors.add(new ItineraryViolation(pointer, "not-blank", "El título no puede estar vacío."));
                        } else if (title.length() > MAX_TITLE) {
                            errors.add(tooLong(pointer, MAX_TITLE));
                        } else {
                            String newTitle = title;
                            renamed = title;
                            changes.add(t -> t.setTitle(newTitle));
                        }
                    }
                }
                case "description" -> {
                    if (value.isNull()) {
                        changes.add(t -> t.setDescription(null));
                    } else if (value.getNodeType() != JsonNodeType.STRING) {
                        errors.add(wrongType(pointer, "un texto o null"));
                    } else if (value.asString().length() > MAX_DESCRIPTION) {
                        errors.add(tooLong(pointer, MAX_DESCRIPTION));
                    } else {
                        String description = blankToNull(value.asString());
                        changes.add(t -> t.setDescription(description));
                    }
                }
                case "visibility" -> {
                    Trip.Visibility parsed = requiredEnum(value, pointer, Trip.Visibility.class, errors);
                    if (parsed != null) {
                        visibility = parsed;
                        changes.add(t -> t.setVisibility(parsed));
                    }
                }
                case "startDate" -> {
                    if (value.isNull()) {
                        changes.add(t -> t.setStartDate(null));
                    } else {
                        LocalDate parsed = parseDate(value, pointer, errors);
                        if (parsed != null) {
                            changes.add(t -> t.setStartDate(parsed));
                        }
                    }
                }
                case "featured" -> {
                    if (value.getNodeType() != JsonNodeType.BOOLEAN) {
                        errors.add(wrongType(pointer, "true o false"));
                    } else {
                        boolean featured = value.asBoolean();
                        changes.add(t -> t.setFeatured(featured));
                    }
                }
                default -> errors.add(new ItineraryViolation(pointer, "unknown-property",
                        "Este campo no existe o no se puede cambiar."));
            }
        }
        rejectIfAny(errors);
        if (visibility != trip.getVisibility()) {
            policy.requirePublishable(TripAccessPolicy.Viewer.current(), visibility,
                    trips.lockAndCheckWithdrawn(id).orElse(false));
        }

        // Antes de aplicar nada: la consulta de los slugs haría un flush a medias, que subiría la versión dos veces.
        // El slug del título por defecto se rehace al dejar de ser privado, con el título que quede. Después no
        // cambia, para no romper enlaces.
        String title = renamed != null ? renamed : trip.getTitle();
        boolean published = trip.getVisibility() == Trip.Visibility.PRIVATE && visibility != Trip.Visibility.PRIVATE;
        String slug = published && DEFAULT_SLUG.matcher(trip.getSlug()).matches()
                && !DEFAULT_SLUG.matcher(slugify(title)).matches() ? uniqueSlug(title) : null;
        List<Object> written = Arrays.asList(trip.getTitle(), trip.getDescription(), trip.getStartDate());
        changes.forEach(change -> change.accept(trip));
        if (slug != null) {
            trip.setSlug(slug);
        }
        // El flush sube la versión y updated_at, que van en la respuesta y en el ETag.
        TripDetails saved = details(trips.saveAndFlush(trip));
        // Publicar o destacar no es escribir el viaje.
        if (!written.equals(Arrays.asList(trip.getTitle(), trip.getDescription(), trip.getStartDate()))) {
            backups.markWrittenBy(id, false);
        }
        return saved;
    }

    /**
     * {@code If-Match} lleva la versión entre comillas, como el ETag:
     * {@code "3"}. Se acepta también la forma débil {@code W/"3"}, aunque
     * RFC 9110 pida comparación fuerte, porque algunos proxies debilitan los
     * ETag al comprimir. Cualquier otra cosa ({@code *} incluido) no coincide.
     */
    static void requireVersion(String ifMatch, long version) {
        if (ifMatch == null || ifMatch.isBlank()) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED,
                    "Falta la cabecera If-Match con la versión del viaje");
        }
        String tag = ifMatch.strip();
        if (tag.startsWith("W/")) {
            tag = tag.substring(2);
        }
        if (!tag.equals(etag(version))) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED,
                    "El viaje ha cambiado desde que lo leíste");
        }
    }

    static String etag(long version) {
        return "\"" + version + "\"";
    }

    /**
     * Del título sale el slug: minúsculas ASCII y guiones; si choca, sufijo {@code -2}, {@code -3}...
     * Se toma el mayor sufijo que hay más uno, con una sola consulta. Dos altas simultáneas pueden
     * elegir el mismo; la que pierde choca con el UNIQUE y {@link #create} la repite.
     */
    private String uniqueSlug(String title) {
        String base = slugify(title);
        List<String> existing = trips.findSlugsFrom(base);
        if (!existing.contains(base)) {
            return base;
        }
        Pattern suffix = Pattern.compile(Pattern.quote(base) + "-(\\d{1,9})");
        int highest = 1;
        for (String slug : existing) {
            Matcher match = suffix.matcher(slug);
            if (match.matches()) {
                highest = Math.max(highest, Integer.parseInt(match.group(1)));
            }
        }
        return base + "-" + (highest + 1);
    }

    static String slugify(String title) {
        return slugify(title, "viaje");
    }

    /** {@code fallback} si del texto no sale ninguna letra o número ASCII. */
    static String slugify(String title, String fallback) {
        String ascii = Normalizer.normalize(title, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        String slug = ascii.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-|-$", "");
        if (slug.length() > MAX_SLUG_BASE) {
            slug = slug.substring(0, MAX_SLUG_BASE).replaceAll("-$", "");
        }
        return slug.isEmpty() ? fallback : slug;
    }

    private static void rejectIfAny(List<ItineraryViolation> errors) {
        if (!errors.isEmpty()) {
            throw invalid(errors);
        }
    }

    /** El mismo formato que los 400 de Bean Validation de {@code platform}. */
    static ErrorResponseException invalid(List<ItineraryViolation> errors) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
                "La petición no cumple las reglas de validación.");
        problem.setType(INVALID_REQUEST);
        problem.setTitle("Petición no válida");
        problem.setProperty("errors", errors);
        return new ErrorResponseException(HttpStatus.BAD_REQUEST, problem, null);
    }

    private static String requiredString(JsonNode value, String pointer, List<ItineraryViolation> errors) {
        if (value.getNodeType() != JsonNodeType.STRING) {
            errors.add(wrongType(pointer, "un texto"));
            return null;
        }
        return value.asString();
    }

    private static <E extends Enum<E>> E requiredEnum(JsonNode value, String pointer, Class<E> type,
            List<ItineraryViolation> errors) {
        if (value.getNodeType() == JsonNodeType.STRING) {
            for (E constant : type.getEnumConstants()) {
                if (constant.name().equals(value.asString())) {
                    return constant;
                }
            }
        }
        List<String> names = List.of(type.getEnumConstants()).stream().map(Enum::name).toList();
        errors.add(new ItineraryViolation(pointer, "invalid-value", "Tiene que ser uno de " + names + "."));
        return null;
    }

    private static LocalDate parseDate(JsonNode value, String pointer, List<ItineraryViolation> errors) {
        if (value.getNodeType() == JsonNodeType.STRING) {
            try {
                return LocalDate.parse(value.asString());
            } catch (DateTimeParseException e) {
                // Cae al error de abajo.
            }
        }
        errors.add(wrongType(pointer, "una fecha AAAA-MM-DD o null"));
        return null;
    }

    private static ItineraryViolation wrongType(String pointer, String expected) {
        return new ItineraryViolation(pointer, "type", "Tiene que ser " + expected + ".");
    }

    private static ItineraryViolation tooLong(String pointer, int max) {
        return new ItineraryViolation(pointer, "size", "Como mucho " + max + " caracteres.");
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
