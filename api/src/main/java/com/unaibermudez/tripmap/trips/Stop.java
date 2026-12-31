package com.unaibermudez.tripmap.trips;

import com.fasterxml.jackson.annotation.JsonValue;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.locationtech.jts.geom.MultiPoint;
import org.locationtech.jts.geom.Point;

@Entity
@Table(name = "stop")
public class Stop {

    public enum TravelMode {
        BUS,
        TRAIN,
        CAR,
        BOAT,
        PLANE,
        FOOT;

        /** En el documento van en minúscula, como en el cliente. */
        @JsonValue
        public String json() {
            return name().toLowerCase(Locale.ROOT);
        }
    }

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "trip_id")
    private Trip trip;

    /** El mismo dato sin pasar por {@link Trip}, para las consultas que también cuentan los de la papelera. */
    @Column(name = "trip_id", insertable = false, updatable = false)
    private UUID tripId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "chapter_id")
    private Chapter chapter;

    @Column(nullable = false)
    private int position;

    @Column(nullable = false)
    private String slug;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String title;

    @Column(nullable = false)
    private String country;

    @JdbcTypeCode(SqlTypes.GEOGRAPHY)
    @Column(nullable = false, columnDefinition = "geography(Point,4326)")
    private Point point;

    @Column(nullable = false)
    private int dayStart;

    private Integer dayEnd;

    @Column(nullable = false)
    private String body = "";

    // Modo y puntos de paso del tramo que llega a esta parada; la primera no tiene.
    @Enumerated(EnumType.STRING)
    private TravelMode arrivalMode;

    @JdbcTypeCode(SqlTypes.GEOGRAPHY)
    @Column(columnDefinition = "geography(MultiPoint,4326)")
    private MultiPoint arrivalVia;

    // Temporal hasta M5 (changelog 0.3-stop-photos): las fotos van en el documento.
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<ItineraryDocument.PhotoDoc> photos = new ArrayList<>();

    protected Stop() {
    }

    Stop(UUID id, Trip trip, Chapter chapter, int position, String slug, String name, String title,
            String country, Point point, int dayStart) {
        this.id = id;
        this.trip = trip;
        this.chapter = chapter;
        this.position = position;
        this.slug = slug;
        this.name = name;
        this.title = title;
        this.country = country;
        this.point = point;
        this.dayStart = dayStart;
    }

    public UUID getId() {
        return id;
    }

    public Chapter getChapter() {
        return chapter;
    }

    public int getPosition() {
        return position;
    }

    public String getSlug() {
        return slug;
    }

    public String getName() {
        return name;
    }

    public String getTitle() {
        return title;
    }

    public String getCountry() {
        return country;
    }

    public Point getPoint() {
        return point;
    }

    public int getDayStart() {
        return dayStart;
    }

    public Integer getDayEnd() {
        return dayEnd;
    }

    public void setDayEnd(Integer dayEnd) {
        this.dayEnd = dayEnd;
    }

    public String getBody() {
        return body;
    }

    public void setBody(String body) {
        this.body = body;
    }

    public TravelMode getArrivalMode() {
        return arrivalMode;
    }

    public MultiPoint getArrivalVia() {
        return arrivalVia;
    }

    public List<ItineraryDocument.PhotoDoc> getPhotos() {
        return photos;
    }

    public void setPhotos(List<ItineraryDocument.PhotoDoc> photos) {
        this.photos = photos;
    }

    public void setArrival(TravelMode mode, MultiPoint via) {
        this.arrivalMode = mode;
        this.arrivalVia = via;
    }
}
