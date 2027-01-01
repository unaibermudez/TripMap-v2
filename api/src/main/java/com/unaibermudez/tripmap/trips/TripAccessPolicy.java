package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.CurrentUser;
import com.unaibermudez.tripmap.identity.EmailVerification;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * La única fuente de verdad sobre quién lee y quién edita un viaje. Ningún
 * controlador compara propietarios por su cuenta: todos los endpoints de
 * {@code /api/v1/trips/**} cargan el viaje con {@link #requireReadable} o
 * {@link #requireEditable}.
 *
 * <p>Si no puedes leer un viaje, la respuesta es 404 y no 403: así no se
 * revela que existe. Si puedes leerlo pero no editarlo, 403.
 *
 * <p>Un viaje en la papelera no existe para nadie, ni para su dueño ni para un
 * administrador, salvo para {@link #requireInTrash} y {@link #canSeePhotos}.
 */
@Component
class TripAccessPolicy {

    static final String NOT_FOUND = "Viaje no encontrado";
    private static final String ADMIN_AUTHORITY = "ROLE_ADMIN";

    /** Quien hace la petición: un usuario (quizá administrador) o nadie. */
    record Viewer(UUID userId, boolean admin) {

        static final Viewer ANONYMOUS = new Viewer(null, false);

        static Viewer current() {
            Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
            if (authentication == null || !authentication.isAuthenticated()
                    || authentication instanceof AnonymousAuthenticationToken) {
                return ANONYMOUS;
            }
            boolean admin = authentication.getAuthorities().stream()
                    .anyMatch(authority -> ADMIN_AUTHORITY.equals(authority.getAuthority()));
            return new Viewer(CurrentUser.id(), admin);
        }

        boolean owns(Trip trip) {
            return userId != null && userId.equals(trip.getOwnerId());
        }
    }

    private final TripRepository trips;
    private final EmailVerification emailVerification;

    TripAccessPolicy(TripRepository trips, EmailVerification emailVerification) {
        this.trips = trips;
        this.emailVerification = emailVerification;
    }

    boolean canRead(Viewer viewer, Trip trip) {
        if (trip.isTrashed()) {
            return false;
        }
        if (canEdit(viewer, trip)) {
            return true;
        }
        return switch (trip.getVisibility()) {
            case PUBLIC -> true;
            // Quien llega con un enlace compartido vigente pasa por canReadByLink.
            case LINK, PRIVATE -> false;
        };
    }

    /** Lo que se enseña a quien trae un enlace vigente de este viaje: uno privado no se abre ni así. */
    boolean canReadByLink(Trip trip) {
        return !trip.isTrashed() && trip.getVisibility() != Trip.Visibility.PRIVATE;
    }

    boolean canEdit(Viewer viewer, Trip trip) {
        return !trip.isTrashed() && (viewer.admin() || viewer.owns(trip));
    }

    /** Las fotos de un viaje que puedes leer y, en la papelera, las de los tuyos. */
    boolean canSeePhotos(Viewer viewer, Trip trip) {
        return trip.isTrashed() ? viewer.owns(trip) : canRead(viewer, trip);
    }

    /** Destacar un viaje en el catálogo es cosa de administradores, aunque el viaje sea tuyo. */
    boolean canFeature(Viewer viewer) {
        return viewer.admin();
    }

    /**
     * Publicar (dejar el viaje público o por enlace) pide el email verificado de
     * quien lo hace, si {@code tripmap.mail.require-verified-email} lo exige;
     * si no, 403 {@code email-not-verified}. Uno retirado por un administrador no lo publica nadie, tampoco otro
     * administrador: 403 {@code trip-withdrawn}. Volver a privado siempre se puede.
     *
     * @param withdrawn si el viaje está retirado, leído con él bloqueado
     */
    void requirePublishable(Viewer viewer, Trip.Visibility visibility, boolean withdrawn) {
        if (visibility != Trip.Visibility.PRIVATE) {
            if (withdrawn) {
                throw new TripWithdrawnException();
            }
            emailVerification.require(viewer.userId());
        }
    }

    /** Subir fotos: poder editar el viaje (404/403) y, si se exige, el email verificado (403). */
    Trip requirePhotoUpload(UUID tripId) {
        Trip trip = requireEditable(tripId);
        emailVerification.require(Viewer.current().userId());
        return trip;
    }

    /** El viaje, si quien hace la petición puede leerlo; si no, 404. */
    Trip requireReadable(UUID tripId) {
        Viewer viewer = Viewer.current();
        return trips.findById(tripId)
                .filter(trip -> canRead(viewer, trip))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND));
    }

    /**
     * El viaje, si es de quien hace la petición y no está en la papelera; si no, 404. Uno público de otra
     * persona tampoco vale, ni ser administrador: es lo único a lo que llega un asistente conectado.
     */
    Trip requireOwned(UUID tripId) {
        Viewer viewer = Viewer.current();
        return trips.findById(tripId)
                .filter(trip -> !trip.isTrashed() && viewer.owns(trip))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND));
    }

    /** El viaje de la papelera, si es de quien hace la petición; si no, 404, también para un administrador. */
    Trip requireInTrash(UUID tripId) {
        Viewer viewer = Viewer.current();
        return trips.findInTrash(tripId)
                .filter(viewer::owns)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND));
    }

    /** El viaje, si quien hace la petición puede editarlo; 404 si ni lo puede leer y 403 si solo lo lee. */
    Trip requireEditable(UUID tripId) {
        Trip trip = requireReadable(tripId);
        if (!canEdit(Viewer.current(), trip)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "No puedes editar este viaje");
        }
        return trip;
    }
}
