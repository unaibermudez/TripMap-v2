package com.unaibermudez.tripmap.trips;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface RouteSegmentRepository extends JpaRepository<RouteSegment, UUID> {

    /** Los tramos del viaje en el orden de sus paradas de llegada. */
    @Query("""
            select rs from RouteSegment rs, Stop s
            where s.id = rs.stopId and s.trip.id = :tripId
            order by s.position
            """)
    List<RouteSegment> findByTripId(UUID tripId);

    /** El recorrido de un viaje como GeoJSON; nulo si no da para una línea. */
    interface SimplifiedRoute {

        UUID getTripId();

        String getGeojson();
    }

    /**
     * El recorrido de varios viajes en una sola consulta, ya simplificado: el tramo que llega a cada parada
     * o, sin él, una recta desde la anterior. La tolerancia es 1/900 del lado mayor del viaje, en Web
     * Mercator (un píxel de una imagen que lo cubra entero), con un mínimo de 120 km de lado, el mismo que
     * usa la portada de la web. Cuatro decimales son unos 11 m.
     */
    @Query(nativeQuery = true, value = """
            with piece as (
                select s.trip_id, s.position,
                    case when row_number() over (partition by s.trip_id order by s.position) = 1 then s.point::geometry
                         else coalesce(rs.geometry::geometry, s.point::geometry) end as geom
                from stop s left join route_segment rs on rs.stop_id = s.id
                where s.trip_id in (:tripIds)
            ), route as (
                select trip_id, ST_Transform(ST_MakeLine(geom order by position), 3857) as line
                from piece group by trip_id having count(*) > 1
            )
            select trip_id as "tripId", ST_AsGeoJSON(ST_Transform(ST_Simplify(line, greatest(
                ST_XMax(line) - ST_XMin(line), ST_YMax(line) - ST_YMin(line), 120000) / 900), 4326), 4) as geojson
            from route""")
    List<SimplifiedRoute> findSimplifiedByTripIds(Collection<UUID> tripIds);
}
