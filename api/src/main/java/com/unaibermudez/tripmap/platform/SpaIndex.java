package com.unaibermudez.tripmap.platform;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Component;

/**
 * Dónde está la SPA compilada. En producción, en {@code classpath:/static/}
 * (dentro del jar); en local, {@code tripmap.web.dist} puede apuntar a
 * {@code ../web/dist} y tiene prioridad.
 */
@Component
public class SpaIndex {

    private final Path dist;

    SpaIndex(@Value("${tripmap.web.dist:}") String dist) {
        this.dist = dist.isBlank() ? null : Path.of(dist).toAbsolutePath().normalize();
    }

    /** Las ubicaciones de los ficheros estáticos, por orden de prioridad. */
    List<Resource> locations() {
        List<Resource> locations = new ArrayList<>();
        if (dist != null) {
            locations.add(new FileSystemResource(dist.toString() + "/"));
        }
        locations.add(new ClassPathResource("static/"));
        return locations;
    }

    /**
     * Un fichero de la SPA por su ruta relativa ({@code photos/islandia/a.jpg}),
     * buscado en el mismo orden que al servirlo. En producción está dentro del
     * jar: se lee con {@link Resource#getContentAsByteArray()}, nunca como fichero.
     */
    public Optional<Resource> file(String path) {
        if (path.startsWith("/") || path.contains("..") || path.contains("\\")) {
            throw new IllegalArgumentException("Ruta no válida: " + path);
        }
        try {
            for (Resource location : locations()) {
                Resource file = location.createRelative(path);
                if (file.isReadable()) {
                    return Optional.of(file);
                }
            }
            return Optional.empty();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** El {@code index.html} sin tocar, o vacío si la SPA no está desplegada. */
    public Optional<String> html() {
        try {
            for (Resource location : locations()) {
                Resource index = location.createRelative("index.html");
                if (index.isReadable()) {
                    return Optional.of(new String(index.getContentAsByteArray(), StandardCharsets.UTF_8));
                }
            }
            return Optional.empty();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
