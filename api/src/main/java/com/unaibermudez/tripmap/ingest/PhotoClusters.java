package com.unaibermudez.tripmap.ingest;

import java.util.List;
import java.util.UUID;

/**
 * Resultado de agrupar un viaje: los grupos por orden de hora, las fotos sin GPS
 * (no se pueden situar) y las que DBSCAN descarta como ruido cuando
 * {@code minPoints > 1}.
 */
public record PhotoClusters(List<PhotoGroup> groups, List<UUID> withoutGps, List<UUID> noise) {
}
