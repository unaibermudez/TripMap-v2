package com.unaibermudez.tripmap.ingest;

import java.sql.Array;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Agrupa las fotos de un viaje en paradas candidatas, todo en una consulta SQL.
 *
 * <p>Espacio: DBSCAN sobre los puntos proyectados a UTM de la zona del centroide
 * del viaje (EPSG 326xx al norte, 327xx al sur), así {@code eps} son metros reales
 * a cualquier latitud (3857 estira 2,3 veces a 64 N). Con la escala de unos
 * cientos de metros el error de UTM es despreciable dentro de unos miles de km del
 * centroide; un viaje que dé la vuelta al mundo no se agrupa bien con una sola
 * zona (límite conocido, no es el caso de uso).
 *
 * <p>Tiempo: dentro de cada cluster espacial, un hueco mayor que {@code gapHours}
 * entre fotos consecutivas ({@code LAG} sobre {@code taken_at}) abre otra visita,
 * es decir, otro grupo. Las fotos sin hora no pueden cortar: se ordenan al final y
 * se quedan en la última visita de su cluster.
 *
 * <p>Las fotos sin GPS no entran; se devuelven aparte.
 */
@Service
public class PhotoClusterer {

    public static final double DEFAULT_EPS_METERS = 300;
    public static final int DEFAULT_MIN_POINTS = 1;
    public static final double DEFAULT_GAP_HOURS = 6;

    private static final String SQL = """
            WITH zone AS (
                SELECT (CASE WHEN avg(gps_lat) >= 0 THEN 32600 ELSE 32700 END
                        + least(60, floor((avg(gps_lng) + 180) / 6)::int + 1)) AS srid
                FROM photo
                WHERE trip_id = ? AND gps_lat IS NOT NULL AND gps_lng IS NOT NULL
            ),
            pts AS (
                SELECT p.id, p.taken_at,
                       ST_Transform(ST_SetSRID(ST_MakePoint(p.gps_lng, p.gps_lat), 4326), z.srid) AS geom
                FROM photo p, zone z
                WHERE p.trip_id = ? AND p.gps_lat IS NOT NULL AND p.gps_lng IS NOT NULL
            ),
            spatial AS (
                SELECT id, taken_at, geom,
                       ST_ClusterDBSCAN(geom, ?::float8, ?::int) OVER () AS cluster
                FROM pts
            ),
            gaps AS (
                SELECT id, taken_at, geom, cluster,
                       taken_at - lag(taken_at) OVER w AS gap
                FROM spatial
                WHERE cluster IS NOT NULL
                WINDOW w AS (PARTITION BY cluster ORDER BY taken_at NULLS LAST, id)
            ),
            visits AS (
                SELECT id, taken_at, geom, cluster,
                       count(*) FILTER (WHERE gap > make_interval(secs => ?::float8 * 3600))
                           OVER (PARTITION BY cluster ORDER BY taken_at NULLS LAST, id) AS visit
                FROM gaps
            )
            SELECT ST_Y(ST_Transform(ST_Centroid(ST_Collect(geom)), 4326)) AS lat,
                   ST_X(ST_Transform(ST_Centroid(ST_Collect(geom)), 4326)) AS lng,
                   min(taken_at) AS first_at, max(taken_at) AS last_at,
                   array_agg(id ORDER BY taken_at NULLS LAST, id) AS photo_ids
            FROM visits
            GROUP BY cluster, visit
            ORDER BY min(taken_at) NULLS LAST, min(id::text)
            """;

    private final JdbcTemplate jdbc;

    PhotoClusterer(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public PhotoClusters cluster(UUID tripId) {
        return cluster(tripId, DEFAULT_EPS_METERS, DEFAULT_MIN_POINTS, DEFAULT_GAP_HOURS);
    }

    public PhotoClusters cluster(UUID tripId, double epsMeters, int minPoints, double gapHours) {
        if (epsMeters <= 0 || minPoints < 1 || gapHours <= 0) {
            throw new IllegalArgumentException("eps y gapHours deben ser positivos y minPoints, al menos 1");
        }
        List<PhotoGroup> groups = jdbc.query(SQL, (rs, i) -> {
            Timestamp first = rs.getTimestamp("first_at");
            Timestamp last = rs.getTimestamp("last_at");
            return new PhotoGroup(rs.getDouble("lat"), rs.getDouble("lng"),
                    first == null ? null : first.toLocalDateTime(), last == null ? null : last.toLocalDateTime(),
                    uuids(rs.getArray("photo_ids")));
        }, tripId, tripId, epsMeters, minPoints, gapHours);

        List<UUID> withoutGps = jdbc.queryForList("""
                SELECT id FROM photo WHERE trip_id = ? AND (gps_lat IS NULL OR gps_lng IS NULL)
                ORDER BY taken_at NULLS LAST, id""", UUID.class, tripId);
        Set<UUID> grouped = groups.stream().flatMap(g -> g.photoIds().stream())
                .collect(Collectors.toSet());
        List<UUID> noise = jdbc.queryForList("""
                SELECT id FROM photo WHERE trip_id = ? AND gps_lat IS NOT NULL AND gps_lng IS NOT NULL
                ORDER BY taken_at NULLS LAST, id""", UUID.class, tripId).stream()
                .filter(id -> !grouped.contains(id)).toList();
        return new PhotoClusters(groups, withoutGps, noise);
    }

    private static List<UUID> uuids(Array array) throws SQLException {
        List<UUID> ids = new ArrayList<>();
        for (Object o : (Object[]) array.getArray()) {
            ids.add((UUID) o);
        }
        return ids;
    }
}
