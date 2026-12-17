package com.unaibermudez.tripmap.ingest;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Una parada candidata: las fotos de una visita a un lugar. {@code firstAt} y
 * {@code lastAt} son la hora de cámara (sin zona) y son {@code null} si ninguna
 * foto del grupo tiene hora. {@code photoIds} va ordenado por hora.
 */
public record PhotoGroup(double lat, double lng, LocalDateTime firstAt, LocalDateTime lastAt,
        List<UUID> photoIds) {

    public int photoCount() {
        return photoIds.size();
    }
}
