package com.unaibermudez.tripmap.trips;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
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

    /**
     * Hash de lo que produce el tramo que llega a {@code to}: los extremos, el
     * modo y los puntos de paso. Si cambia, la geometría guardada ya no vale.
     */
    static String inputHash(ItineraryDocument.StopDoc from, ItineraryDocument.StopDoc to) {
        List<List<Double>> via = to.arrivalVia() == null ? List.of() : to.arrivalVia();
        String input = from.coords() + "|" + to.coords() + "|" + to.arrivalMode() + "|" + via;
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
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
