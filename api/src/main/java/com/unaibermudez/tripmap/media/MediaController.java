package com.unaibermudez.tripmap.media;

import java.time.Duration;
import java.util.Set;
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

    private static final Set<String> VARIANTS = Set.of("large", "thumb");

    private final PhotoStorage storage;

    MediaController(PhotoStorage storage) {
        this.storage = storage;
    }

    @GetMapping(value = "/media/{id}/{variant}", produces = MediaType.IMAGE_JPEG_VALUE)
    ResponseEntity<byte[]> photo(@PathVariable UUID id, @PathVariable String variant) {
        if (!VARIANTS.contains(variant)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        byte[] jpeg;
        try {
            jpeg = storage.get(PhotoService.key(id, variant));
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        // El fichero de un id no cambia nunca; `private` para que una caché compartida no guarde
        // la foto de un viaje privado.
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable())
                .body(jpeg);
    }
}
