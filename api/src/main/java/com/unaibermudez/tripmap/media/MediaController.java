package com.unaibermudez.tripmap.media;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Los ficheros de las fotos. La dirección lleva el id de la foto, un UUID
 * aleatorio que solo aparece en el itinerario del viaje: quien puede leer el
 * viaje lo conoce y quien no, no lo adivina. No pide token porque un
 * {@code <img>} no puede enviarlo.
 */
@RestController
class MediaController {

    private final PhotoStorage storage;

    MediaController(PhotoStorage storage) {
        this.storage = storage;
    }

    @GetMapping(value = "/media/{id}/{variant}", produces = MediaType.IMAGE_JPEG_VALUE)
    ResponseEntity<byte[]> photo(@PathVariable UUID id, @PathVariable String variant) {
        if (!PhotoService.VARIANTS.contains(variant)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        Optional<byte[]> jpeg = read(id, variant);
        if (jpeg.isPresent()) {
            // El fichero de un id no cambia nunca; `private` para que una caché compartida no guarde
            // la foto de un viaje privado.
            return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable())
                    .body(jpeg.get());
        }
        // Una intermedia que aún no está generada: la grande, y por poco tiempo, para que el
        // navegador no la guarde un año con el nombre de la que falta.
        if (variant.startsWith("w")) {
            byte[] large = read(id, "large").orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePrivate())
                    .body(large);
        }
        throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private Optional<byte[]> read(UUID id, String variant) {
        try {
            return Optional.of(storage.get(PhotoService.key(id, variant)));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }
}
