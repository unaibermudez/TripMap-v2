package com.unaibermudez.tripmap.sharing;

import com.unaibermudez.tripmap.trips.SharedTrips;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Los enlaces de los viajes de la propia cuenta, para el módulo {@code mcp}. Es su única entrada a {@code sharing}
 * y todo pasa por {@link SharedTrips#lockOwned}, que bloquea la cuenta y el viaje antes de tocar los enlaces.
 */
@Service
@Transactional
public class OwnedShareLinks {

    /** Las caducidades que se pueden pedir, las de la web. */
    public static final List<String> EXPIRIES = Stream.of(ShareLinkService.Expiry.values()).map(Enum::name).toList();

    /** {@code token}, que no se puede volver a pedir, va en {@code /s/{token}}. {@code opens}, si el viaje no es privado. */
    public record Created(String token, Instant expiresAt, boolean opens) {
    }

    private final SharedTrips trips;
    private final ShareLinkService links;

    OwnedShareLinks(SharedTrips trips, ShareLinkService links) {
        this.trips = trips;
        this.links = links;
    }

    /** {@code expiry}, una de {@link #EXPIRIES}. */
    public Created create(UUID tripId, String expiry) {
        boolean opens = trips.lockOwned(tripId);
        ShareLinkService.CreatedShareLink created = links.create(tripId, ShareLinkService.Expiry.valueOf(expiry));
        return new Created(created.token(), created.link().expiresAt(), opens);
    }

    /** Devuelve cuántos dejan de valer. */
    public int revokeAll(UUID tripId) {
        trips.lockOwned(tripId);
        return links.revokeAll(tripId);
    }
}
