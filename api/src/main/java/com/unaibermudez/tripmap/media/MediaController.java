package com.unaibermudez.tripmap.media;

import com.unaibermudez.tripmap.identity.MediaSession;
import com.unaibermudez.tripmap.sharing.PhotoLinks;
import com.unaibermudez.tripmap.trips.PhotoAccess;
import io.swagger.v3.oas.annotations.Parameter;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Los ficheros de las fotos (ADR 0010). Cada petición comprueba si quien la hace puede ver la foto: por la
 * cookie de la sesión ({@link MediaSession}), por el permiso de un enlace compartido ({@link PhotoLinks}) o
 * porque está en un viaje público. Sin permiso, el mismo 404 que si no existiera.
 */
@RestController
class MediaController {

    /** Una semana sin volver a preguntar; después basta un 304. Más tardaría de más en notarse que ya no es pública. */
    private static final CacheControl PUBLIC = CacheControl.maxAge(Duration.ofDays(7)).cachePrivate();
    private static final CacheControl PUBLIC_FALLBACK = CacheControl.maxAge(Duration.ofMinutes(5)).cachePrivate();
    /** El navegador la guarda, pero pregunta cada vez: el permiso se comprueba antes de contestar 304. */
    private static final CacheControl RESTRICTED = CacheControl.noCache().cachePrivate();

    private final PhotoStorage storage;
    private final PhotoAccess access;
    private final MediaSession sessions;
    private final PhotoLinks links;

    MediaController(PhotoStorage storage, PhotoAccess access, MediaSession sessions, PhotoLinks links) {
        this.storage = storage;
        this.access = access;
        this.sessions = sessions;
        this.links = links;
    }

    @GetMapping(value = "/media/{id}/{variant}", produces = MediaType.IMAGE_JPEG_VALUE)
    ResponseEntity<byte[]> photo(@PathVariable UUID id, @PathVariable String variant,
            @Parameter(description = "Permiso de un enlace compartido; viene ya puesto en el `src` de sus fotos.")
            @RequestParam(name = PhotoLinks.PARAM, required = false) String link,
            @Parameter(hidden = true) @CookieValue(name = MediaSession.COOKIE, required = false) String session,
            @Parameter(hidden = true)
            @RequestHeader(name = HttpHeaders.IF_NONE_MATCH, required = false) String ifNoneMatch) {
        if (!PhotoService.VARIANTS.contains(variant)) {
            throw notFound();
        }
        PhotoAccess.Audience audience = access.audience(id, () -> sessions.viewer(session),
                () -> links.tripOf(id, link));
        if (audience == PhotoAccess.Audience.NOBODY) {
            throw notFound();
        }
        boolean everyone = audience == PhotoAccess.Audience.EVERYONE;
        CacheControl cache = everyone ? PUBLIC : RESTRICTED;
        // El fichero de una dirección no cambia nunca, así que su nombre basta y el 304 no pasa por el almacén.
        String etag = '"' + variant + '"';
        if (ifNoneMatch != null && ifNoneMatch.contains(etag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED).eTag(etag).cacheControl(cache).build();
        }
        Optional<byte[]> jpeg = read(id, variant);
        if (jpeg.isPresent()) {
            return ResponseEntity.ok().eTag(etag).cacheControl(cache).body(jpeg.get());
        }
        // Una intermedia que aún no está generada: la grande, y por poco tiempo, para que el
        // navegador no la guarde con el nombre de la que falta.
        if (variant.startsWith("w")) {
            byte[] large = read(id, "large").orElseThrow(MediaController::notFound);
            return ResponseEntity.ok().cacheControl(everyone ? PUBLIC_FALLBACK : RESTRICTED).body(large);
        }
        throw notFound();
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private Optional<byte[]> read(UUID id, String variant) {
        try {
            return Optional.of(storage.get(PhotoService.key(id, variant)));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }
}
