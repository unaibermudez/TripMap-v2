package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.CurrentUser;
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
 */
@Component
class TripAccessPolicy {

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

    TripAccessPolicy(TripRepository trips) {
        this.trips = trips;
    }

    boolean canRead(Viewer viewer, Trip trip) {
        if (canEdit(viewer, trip)) {
            return true;
        }
        return switch (trip.getVisibility()) {
            case PUBLIC -> true;
            // En M3, un LINK también lo leerá quien llegue con un enlace compartido válido.
            case LINK, PRIVATE -> false;
        };
    }

    boolean canEdit(Viewer viewer, Trip trip) {
        return viewer.admin() || viewer.owns(trip);
    }

    /** Destacar un viaje en el catálogo es cosa de administradores, aunque el viaje sea tuyo. */
    boolean canFeature(Viewer viewer) {
        return viewer.admin();
    }

    /** El viaje, si quien hace la petición puede leerlo; si no, 404. */
    Trip requireReadable(UUID tripId) {
        Viewer viewer = Viewer.current();
        return trips.findById(tripId)
                .filter(trip -> canRead(viewer, trip))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Viaje no encontrado"));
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
