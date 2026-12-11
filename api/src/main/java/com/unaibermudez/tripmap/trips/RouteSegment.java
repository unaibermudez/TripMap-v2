package com.unaibermudez.tripmap.trips;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.locationtech.jts.geom.LineString;

/** Geometría calculada del tramo que llega a una parada. */
@Entity
@Table(name = "route_segment")
public class RouteSegment {

    public enum Source {
        SPLINE,
        ARC,
        OSRM
    }

    @Id
    private UUID stopId;

    @JdbcTypeCode(SqlTypes.GEOGRAPHY)
    @Column(nullable = false, columnDefinition = "geography(LineString,4326)")
    private LineString geometry;

    @Column(name = "distance_m")
    private Double distanceM;

    @Column(name = "duration_s")
    private Integer durationS;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Source source;

    // Hash de lo que produjo la geometría (extremos, modo, puntos de paso):
    // si cambia, hay que recalcularla.
    @Column(nullable = false)
    private String inputHash;

    @Column(nullable = false)
    private Instant computedAt;

    protected RouteSegment() {
    }

    public RouteSegment(UUID stopId, LineString geometry, Source source, String inputHash, Instant computedAt) {
        this.stopId = stopId;
        this.geometry = geometry;
        this.source = source;
        this.inputHash = inputHash;
        this.computedAt = computedAt;
    }

    public UUID getStopId() {
        return stopId;
    }

    public LineString getGeometry() {
        return geometry;
    }

    public Double getDistanceM() {
        return distanceM;
    }

    public Integer getDurationS() {
        return durationS;
    }

    public void setMetrics(Double distanceM, Integer durationS) {
        this.distanceM = distanceM;
        this.durationS = durationS;
    }

    public Source getSource() {
        return source;
    }

    public String getInputHash() {
        return inputHash;
    }

    public Instant getComputedAt() {
        return computedAt;
    }
}
