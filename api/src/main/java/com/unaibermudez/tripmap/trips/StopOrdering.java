package com.unaibermudez.tripmap.trips;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Sugiere un orden de paradas más corto: vecino más cercano desde la primera
 * parada y mejora con 2-opt. El recorrido es abierto y la primera parada
 * queda fija (es el punto de partida); la última es libre. La distancia es en
 * línea recta (haversine): sirve para ordenar y no gasta cuota de OSRM.
 *
 * <p>Es determinista: los empates se resuelven por el orden original. Parte
 * de dos órdenes, el original y el del vecino más cercano, los mejora con
 * 2-opt y devuelve el más corto; si ninguno gana al original, lo devuelve.
 */
final class StopOrdering {

    private static final double EARTH_RADIUS_M = 6_371_008.8;
    private static final double EPSILON = 1e-6;

    /** La posición de una parada, en grados. */
    record Point(double lat, double lng) {
    }

    /** El orden como índices del listado original y su longitud en metros. */
    record Result(List<Integer> order, double distanceM) {
    }

    private final double[][] distances;

    StopOrdering(List<Point> points) {
        int n = points.size();
        distances = new double[n][n];
        for (int i = 0; i < n; i++) {
            for (int j = i + 1; j < n; j++) {
                double d = haversine(points.get(i), points.get(j));
                distances[i][j] = d;
                distances[j][i] = d;
            }
        }
    }

    /** El mejor orden encontrado, como índices de {@code points}; la primera parada no se mueve. */
    static Result suggest(List<Point> points) {
        StopOrdering ordering = new StopOrdering(points);
        List<Integer> original = identity(points.size());
        double originalLength = ordering.length(original);
        if (points.size() <= 2) {
            return new Result(original, originalLength);
        }
        List<Integer> best = original;
        double bestLength = originalLength;
        for (List<Integer> start : List.of(original, ordering.nearestNeighbour())) {
            List<Integer> improved = ordering.twoOpt(start);
            double length = ordering.length(improved);
            if (length < bestLength - EPSILON) {
                best = improved;
                bestLength = length;
            }
        }
        return new Result(best, bestLength);
    }

    static double length(List<Point> points, List<Integer> order) {
        return new StopOrdering(points).length(order);
    }

    /** Metros de recorrer los puntos tal cual vienen. */
    static double pathLength(List<Point> points) {
        double total = 0;
        for (int i = 1; i < points.size(); i++) {
            total += haversine(points.get(i - 1), points.get(i));
        }
        return total;
    }

    static double haversine(Point a, Point b) {
        double lat1 = Math.toRadians(a.lat());
        double lat2 = Math.toRadians(b.lat());
        double dLat = lat2 - lat1;
        double dLng = Math.toRadians(b.lng() - a.lng());
        double h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
    }

    List<Integer> nearestNeighbour() {
        int n = distances.length;
        List<Integer> remaining = new ArrayList<>(identity(n).subList(1, n));
        List<Integer> order = new ArrayList<>(List.of(0));
        while (!remaining.isEmpty()) {
            int from = order.getLast();
            int best = 0;
            for (int k = 1; k < remaining.size(); k++) {
                // Estrictamente menor: en un empate gana el que iba antes.
                if (distances[from][remaining.get(k)] < distances[from][remaining.get(best)]) {
                    best = k;
                }
            }
            order.add(remaining.remove(best));
        }
        return order;
    }

    /** Invierte tramos mientras acorte el recorrido; la posición 0 no se toca y el final es libre. */
    List<Integer> twoOpt(List<Integer> start) {
        List<Integer> order = new ArrayList<>(start);
        int n = order.size();
        boolean improved = true;
        while (improved) {
            improved = false;
            for (int i = 1; i < n - 1; i++) {
                for (int j = i + 1; j < n; j++) {
                    int before = order.get(i - 1);
                    int first = order.get(i);
                    int last = order.get(j);
                    double delta = distances[before][last] - distances[before][first];
                    if (j < n - 1) {
                        int after = order.get(j + 1);
                        delta += distances[first][after] - distances[last][after];
                    }
                    if (delta < -EPSILON) {
                        Collections.reverse(order.subList(i, j + 1));
                        improved = true;
                    }
                }
            }
        }
        return order;
    }

    double length(List<Integer> order) {
        double total = 0;
        for (int i = 1; i < order.size(); i++) {
            total += distances[order.get(i - 1)][order.get(i)];
        }
        return total;
    }

    private static List<Integer> identity(int n) {
        List<Integer> order = new ArrayList<>(n);
        for (int i = 0; i < n; i++) {
            order.add(i);
        }
        return order;
    }
}
