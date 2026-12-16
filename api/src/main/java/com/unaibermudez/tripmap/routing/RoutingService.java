package com.unaibermudez.tripmap.routing;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Service
public class RoutingService {

    /** Metros mínimos entre puntos: OSRM trae mucho más detalle del que se ve. */
    private static final double MIN_STEP_M = 25;

    private final JdbcTemplate jdbc;
    private final JsonMapper json;
    private final OsrmClient osrm;
    private final int dailyQuota;

    RoutingService(JdbcTemplate jdbc, JsonMapper json, OsrmClient osrm, RoutingProperties properties) {
        this.jdbc = jdbc;
        this.json = json;
        this.osrm = osrm;
        this.dailyQuota = properties.dailyQuota();
    }

    /**
     * La ruta en coche por {@code points} (dos o más posiciones {@code [lng, lat]}),
     * con sus extremos clavados en el primero y el último. Vacío si no hay
     * carretera entre ellos. La caché no gasta cuota.
     *
     * @throws RoutingUnavailableException   si OSRM falla; se puede reintentar.
     * @throws RoutingQuotaExceededException si {@code userId} ya no puede pedir más hoy.
     */
    public Optional<Route> drivingRoute(List<List<Double>> points, UUID userId) {
        String key = key(points);
        List<Optional<Route>> cached = jdbc.query(
                "SELECT coordinates::text, distance_m, duration_s FROM route_cache WHERE key = ?",
                (row, n) -> row.getString(1) == null ? Optional.<Route>empty()
                        : Optional.of(new Route(json.readValue(row.getString(1), new TypeReference<>() {
                        }), row.getDouble(2), row.getDouble(3))),
                key);
        if (!cached.isEmpty()) {
            return cached.getFirst();
        }
        spend(userId);
        Optional<Route> route = osrm.route(points).map(found -> new Route(
                thin(found.coordinates(), points.getFirst(), points.getLast()), found.distanceM(), found.durationS()));
        jdbc.update("""
                INSERT INTO route_cache (key, coordinates, distance_m, duration_s)
                VALUES (?, ?::jsonb, ?, ?) ON CONFLICT (key) DO NOTHING""", key,
                route.map(r -> json.writeValueAsString(r.coordinates())).orElse(null),
                route.map(Route::distanceM).orElse(null), route.map(Route::durationS).orElse(null));
        return route;
    }

    /** Apunta una petición más; la cuenta también si OSRM luego falla. */
    private void spend(UUID userId) {
        int written = jdbc.update("""
                INSERT INTO route_usage (user_id, day, requests) VALUES (?, current_date, 1)
                ON CONFLICT (user_id, day) DO UPDATE SET requests = route_usage.requests + 1
                WHERE route_usage.requests < ?""", userId, dailyQuota);
        if (written == 0) {
            throw new RoutingQuotaExceededException();
        }
    }

    private static List<List<Double>> thin(List<List<Double>> line, List<Double> from, List<Double> to) {
        List<List<Double>> kept = new ArrayList<>();
        kept.add(from);
        for (List<Double> point : line.subList(1, line.size() - 1)) {
            if (metres(kept.getLast(), point) >= MIN_STEP_M) {
                kept.add(point);
            }
        }
        kept.add(to);
        return kept;
    }

    /** Distancia aproximada entre dos posiciones cercanas. */
    private static double metres(List<Double> a, List<Double> b) {
        double dLat = (b.get(1) - a.get(1)) * 111_320;
        double dLng = (b.get(0) - a.get(0)) * 111_320 * Math.cos(Math.toRadians((a.get(1) + b.get(1)) / 2));
        return Math.hypot(dLat, dLng);
    }

    private static String key(List<List<Double>> points) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(points.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
