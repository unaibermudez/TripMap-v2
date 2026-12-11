package com.unaibermudez.tripmap.trips;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.locationtech.jts.geom.Point;

@Entity
@Table(name = "chapter")
public class Chapter {

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "trip_id")
    private Trip trip;

    @Column(nullable = false)
    private int position;

    @Column(nullable = false)
    private String title;

    private String subtitle;

    @Column(nullable = false)
    private String color;

    @OneToMany(mappedBy = "chapter", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("position")
    private List<Stop> stops = new ArrayList<>();

    protected Chapter() {
    }

    Chapter(Trip trip, int position, String title, String color) {
        this.id = UUID.randomUUID();
        this.trip = trip;
        this.position = position;
        this.title = title;
        this.color = color;
    }

    /** El id de la parada lo genera el cliente, por eso se recibe. */
    public Stop addStop(UUID id, int position, String slug, String name, String title, String country,
            Point point, int dayStart) {
        Stop stop = new Stop(id, trip, this, position, slug, name, title, country, point, dayStart);
        stops.add(stop);
        return stop;
    }

    public UUID getId() {
        return id;
    }

    public Trip getTrip() {
        return trip;
    }

    public int getPosition() {
        return position;
    }

    public String getTitle() {
        return title;
    }

    public String getSubtitle() {
        return subtitle;
    }

    public void setSubtitle(String subtitle) {
        this.subtitle = subtitle;
    }

    public String getColor() {
        return color;
    }

    public List<Stop> getStops() {
        return stops;
    }
}
