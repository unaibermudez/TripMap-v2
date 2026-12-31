package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.MediaSession;
import com.unaibermudez.tripmap.trips.TripAccessPolicy.Viewer;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Quién puede ver una foto: quien puede leer alguno de los viajes que la contienen, según
 * {@link TripAccessPolicy}, y quien la subió, aunque aún no esté en ninguna parada. Si solo está en viajes de la
 * papelera, únicamente los dueños de esos viajes.
 */
@Service
public class PhotoAccess {

    public enum Audience {
        /** Ni quien pregunta ni, quizá, nadie: no se distingue de una foto que no existe. */
        NOBODY,
        /** Quien pregunta puede verla, pero no todo el mundo. */
        RESTRICTED,
        EVERYONE
    }

    private final PhotoReferences references;
    private final TripRepository trips;
    private final TripAccessPolicy policy;
    private final JdbcTemplate jdbc;

    PhotoAccess(PhotoReferences references, TripRepository trips, TripAccessPolicy policy, JdbcTemplate jdbc) {
        this.references = references;
        this.trips = trips;
        this.policy = policy;
        this.jdbc = jdbc;
    }

    /**
     * {@code session} y {@code linkTrip} (el viaje del enlace compartido con el que se pide) solo se resuelven
     * si la foto no es pública: así las públicas no pagan esas consultas.
     * Sin transacción a propósito: abrirla y cerrarla costaba más que la consulta.
     */
    public Audience audience(UUID photoId, Supplier<Optional<MediaSession.Viewer>> session,
            Supplier<Optional<UUID>> linkTrip) {
        List<Trip> containing = trips.findContainingPhoto(PhotoReferences.src(photoId));
        if (containing.stream().anyMatch(trip -> policy.canRead(Viewer.ANONYMOUS, trip))) {
            return Audience.EVERYONE;
        }
        Optional<UUID> linked = containing.isEmpty() ? Optional.empty() : linkTrip.get();
        if (linked.isPresent() && containing.stream()
                .anyMatch(trip -> trip.getId().equals(linked.get()) && policy.canReadByLink(trip))) {
            return Audience.RESTRICTED;
        }
        Optional<Viewer> viewer = session.get().map(user -> new Viewer(user.userId(), user.admin()));
        if (viewer.isPresent() && canSee(viewer.get(), containing, () -> isUploader(viewer.get(), photoId))) {
            return Audience.RESTRICTED;
        }
        return Audience.NOBODY;
    }

    /** Por alguno de los viajes en que está o por haberla subido, que no vale si solo está en papeleras. */
    private boolean canSee(Viewer viewer, Collection<Trip> containing, BooleanSupplier uploader) {
        if (containing.stream().anyMatch(trip -> policy.canSeePhotos(viewer, trip))) {
            return true;
        }
        boolean onlyInTrash = !containing.isEmpty() && containing.stream().allMatch(Trip::isTrashed);
        return !onlyInTrash && uploader.getAsBoolean();
    }

    private boolean isUploader(Viewer viewer, UUID photoId) {
        return !jdbc.queryForList("SELECT 1 FROM photo WHERE id = ? AND owner_id = ?", Integer.class, photoId,
                viewer.userId()).isEmpty();
    }

    /** {@code forbidden}, las que no se pueden colocar; {@code known}, las que tienen fila en {@code photo}. */
    record Placement(Set<UUID> forbidden, Set<UUID> known) {
    }

    /**
     * Qué puede hacer quien edita {@code tripId} con {@code photoIds}, que aún no están guardadas en él. Una foto
     * subida solo la coloca quien la subió (salvo que esté solo en papeleras ajenas) o cualquiera que edite el
     * viaje en que se subió: verla no basta, porque el viaje la conservaría aunque su autor la quitara o la hiciera
     * privada, y a costa de su cuota. Las que no tienen fila (las semillas) no tienen autor: vale con verlas, y si
     * no están en ningún viaje solo las coloca un administrador, para poder deshacer cuando quita una.
     */
    Placement placementIn(UUID tripId, Collection<UUID> photoIds) {
        if (photoIds.isEmpty()) {
            return new Placement(Set.of(), Set.of());
        }
        Viewer viewer = Viewer.current();
        Set<UUID> known = new HashSet<>();
        Set<UUID> uploaded = new HashSet<>();
        Set<UUID> doubtful = new HashSet<>(photoIds);
        jdbc.query("SELECT id, owner_id = ?, trip_id IS NOT DISTINCT FROM ? FROM photo WHERE id = ANY (?::uuid[])",
                row -> {
                    UUID id = row.getObject(1, UUID.class);
                    known.add(id);
                    if (row.getBoolean(2)) {
                        uploaded.add(id);
                    }
                    if (row.getBoolean(3)) {
                        doubtful.remove(id);
                    }
                }, viewer.userId(), tripId, PhotoReferences.array(photoIds));
        Map<UUID, Set<UUID>> placed = references.tripsWith(doubtful);
        Map<UUID, Trip> byId = trips.findAllWithTrash(
                placed.values().stream().flatMap(Set::stream).collect(Collectors.toSet())).stream()
                .collect(Collectors.toMap(Trip::getId, Function.identity()));
        doubtful.removeIf(id -> {
            List<Trip> containing = placed.getOrDefault(id, Set.of()).stream().map(byId::get)
                    .filter(Objects::nonNull).toList();
            if (known.contains(id)) {
                return uploaded.contains(id) && canSee(viewer, containing, () -> true);
            }
            return containing.isEmpty() ? viewer.admin() : canSee(viewer, containing, () -> false);
        });
        return new Placement(doubtful, known);
    }

    /**
     * Las de {@code photoIds} que una copia no puede devolver a {@code tripId}, con el viaje ya bloqueado: las que no
     * puede colocar quien edita y las que ya no existen. Tampoco una sin fila que no esté en ningún viaje, aunque
     * edite un administrador: no se distingue de una subida que el barrido borró.
     */
    Set<UUID> missingFor(UUID tripId, Collection<UUID> photoIds) {
        Placement placement = placementIn(tripId, photoIds);
        Set<UUID> missing = new HashSet<>(photoIds);
        missing.removeAll(placement.known());
        missing.removeAll(references.tripsWith(missing).keySet());
        missing.addAll(placement.forbidden());
        missing.addAll(lockAndFindGone(placement.known()));
        return missing;
    }

    /**
     * Bloquea hasta el final de la transacción las filas de {@code known} y devuelve las que ya no existen: el
     * barrido de {@code media} las borró mientras tanto. Se llama con el viaje ya bloqueado (cuenta, viaje, foto).
     */
    Set<UUID> lockAndFindGone(Set<UUID> known) {
        if (known.isEmpty()) {
            return Set.of();
        }
        Set<UUID> gone = new HashSet<>(known);
        jdbc.queryForList("SELECT id FROM photo WHERE id = ANY (?::uuid[]) ORDER BY id FOR KEY SHARE", UUID.class,
                (Object) PhotoReferences.array(known)).forEach(gone::remove);
        return gone;
    }
}
