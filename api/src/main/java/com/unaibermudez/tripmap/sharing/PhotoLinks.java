package com.unaibermudez.tripmap.sharing;

import com.unaibermudez.tripmap.identity.MediaSignatures;
import com.unaibermudez.tripmap.trips.PhotoReferences;
import com.unaibermudez.tripmap.trips.TripView;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * El permiso con el que quien abre un enlace compartido pide las fotos del viaje (ADR 0010). Va en la
 * dirección de cada foto, {@code ?link=<id del enlace>.<firma>}, y no lleva el token: con la dirección de
 * una foto no se abre ni el viaje ni otra foto.
 */
@Service
public class PhotoLinks {

    public static final String PARAM = "link";

    private static final String PURPOSE = "link";
    private static final Pattern FORMAT = Pattern.compile("([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\\.([A-Za-z0-9_-]{43})");

    private final MediaSignatures signatures;
    private final ShareLinkService links;

    PhotoLinks(MediaSignatures signatures, ShareLinkService links) {
        this.signatures = signatures;
        this.links = links;
    }

    /** El viaje con el permiso del enlace en la dirección de sus fotos subidas. */
    TripView withPermits(TripView trip, UUID linkId) {
        return trip.mapPhotoSrc(src -> PhotoReferences.idOf(src)
                .map(photoId -> src + "?" + PARAM + "=" + linkId + "." + signatures.sign(PURPOSE, linkId, photoId))
                .orElse(src));
    }

    /** El viaje del enlace, si el permiso es de esta foto y el enlace sigue vigente ahora. */
    public Optional<UUID> tripOf(UUID photoId, String permit) {
        Matcher parts = FORMAT.matcher(permit == null ? "" : permit);
        if (!parts.matches()) {
            return Optional.empty();
        }
        UUID linkId = UUID.fromString(parts.group(1));
        if (!signatures.matches(parts.group(2), PURPOSE, linkId, photoId)) {
            return Optional.empty();
        }
        return links.activeTrip(linkId);
    }
}
