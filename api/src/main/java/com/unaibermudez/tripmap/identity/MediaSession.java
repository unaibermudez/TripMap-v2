package com.unaibermudez.tripmap.identity;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Quién pide una foto. Un {@code <img>} no puede mandar el token de acceso, así que la sesión pone además la
 * cookie {@value #COOKIE}, que solo viaja a {@code /media} y solo sirve ahí: lleva la familia del refresh
 * firmada. Vale mientras la sesión siga abierta y la cuenta activa, que se comprueba en cada petición.
 */
@Service
public class MediaSession {

    public static final String COOKIE = "tripmap_media";
    static final String COOKIE_PATH = "/media";

    private static final String PURPOSE = "session";
    private static final Pattern FORMAT = Pattern.compile("([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\\.([A-Za-z0-9_-]{43})");

    public record Viewer(UUID userId, boolean admin) {
    }

    private final MediaSignatures signatures;
    private final AppUserRepository users;

    MediaSession(MediaSignatures signatures, AppUserRepository users) {
        this.signatures = signatures;
        this.users = users;
    }

    String cookieValue(UUID familyId) {
        return familyId + "." + signatures.sign(PURPOSE, familyId);
    }

    /** Vacío sin cookie, con una que no es nuestra o si la sesión ya no vale. */
    @Transactional(readOnly = true)
    public Optional<Viewer> viewer(String cookie) {
        Matcher parts = FORMAT.matcher(cookie == null ? "" : cookie);
        if (!parts.matches()) {
            return Optional.empty();
        }
        UUID familyId = UUID.fromString(parts.group(1));
        if (!signatures.matches(parts.group(2), PURPOSE, familyId)) {
            return Optional.empty();
        }
        return users.findByOpenSession(familyId, Instant.now())
                .map(user -> new Viewer(user.getId(), user.getRole() == AppUser.Role.ADMIN));
    }
}
