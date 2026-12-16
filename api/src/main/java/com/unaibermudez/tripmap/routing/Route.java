package com.unaibermudez.tripmap.routing;

import java.util.List;

/** Una ruta por carretera: posiciones {@code [lng, lat]}, metros y segundos. */
public record Route(List<List<Double>> coordinates, double distanceM, double durationS) {
}
