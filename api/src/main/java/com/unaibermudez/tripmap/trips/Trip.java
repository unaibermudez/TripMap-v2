package com.unaibermudez.tripmap.trips;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.annotations.UpdateTimestamp;

/**
 * Un viaje en la papelera no existe para JPQL ni para {@code findById}: el filtro va aquí para que ninguna consulta
 * nueva tenga que acordarse. Las que sí lo necesitan son SQL nativo en {@link TripRepository}.
 */
@Entity
@Table(name = "trip")
@SQLRestriction("deleted_at IS NULL")
public class Trip {

    public enum Kind {
        JOURNEY,
        TEMPLATE
    }

    public enum Visibility {
        PRIVATE,
        LINK,
        PUBLIC
    }

    @Id
    private UUID id;

    // Solo el id: trips no depende de las clases de identity.
    @Column(nullable = false)
    private UUID ownerId;

    @Column(nullable = false)
    private String slug;

    @Column(nullable = false)
    private String title;

    private String description;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Kind kind;

    private LocalDate startDate;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Visibility visibility;

    private boolean featured;

    private UUID coverPhotoId;

    private UUID sourceTripId;

    // Envoltorio y no primitivo: con null, Spring Data sabe que el viaje es nuevo.
    @Version
    private Long version;

    @CreationTimestamp
    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(nullable = false)
    private Instant updatedAt;

    /** Desde cuándo está en la papelera. Solo la escribe {@link TripTrash}, por SQL. */
    @Column(insertable = false, updatable = false)
    private Instant deletedAt;

    /**
     * Cuándo lo retiró un administrador; mientras la tenga no sale de privado ({@link TripAccessPolicy}). Solo se
     * escribe desde aquí al copiar un viaje: retirar y permitir van por SQL en {@link TripRepository}, y guardar un
     * viaje leído antes no puede deshacerlos.
     */
    @Column(updatable = false)
    private Instant withdrawnAt;

    /** Si la ruta, el título, la descripción o la fecha los guardó por última vez un asistente. {@link TripBackups}. */
    @Column(insertable = false, updatable = false)
    private boolean lastWrittenByAssistant;

    @OneToMany(mappedBy = "trip", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("position")
    private List<Chapter> chapters = new ArrayList<>();

    protected Trip() {
    }

    public Trip(UUID ownerId, String slug, String title, Kind kind, Visibility visibility) {
        this.id = UUID.randomUUID();
        this.ownerId = ownerId;
        this.slug = slug;
        this.title = title;
        this.kind = kind;
        this.visibility = visibility;
    }

    public Chapter addChapter(int position, String title, String color) {
        Chapter chapter = new Chapter(this, position, title, color);
        chapters.add(chapter);
        return chapter;
    }

    /**
     * Marca el viaje como cambiado aunque solo cambie su itinerario, que se
     * escribe por SQL: en el siguiente flush sube la versión, con la
     * comprobación de {@code @Version} en el {@code WHERE}.
     */
    void touch() {
        this.updatedAt = Instant.now();
    }

    boolean isLastWrittenByAssistant() {
        return lastWrittenByAssistant;
    }

    public UUID getId() {
        return id;
    }

    public UUID getOwnerId() {
        return ownerId;
    }

    public String getSlug() {
        return slug;
    }

    public String getTitle() {
        return title;
    }

    void setSlug(String slug) {
        this.slug = slug;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public void setVisibility(Visibility visibility) {
        this.visibility = visibility;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public Kind getKind() {
        return kind;
    }

    public boolean isIdea() {
        return isIdea(kind, ownerId);
    }

    /**
     * «Idea de viaje»: una plantilla generada por la cuenta de la plataforma. Hacen falta las dos cosas: la
     * semilla también crea viajes corrientes, y una plantilla antigua de una persona es un viaje suyo más.
     * La regla vive solo aquí, porque de ella depende qué se puede copiar.
     */
    static boolean isIdea(Kind kind, UUID ownerId) {
        return kind == Kind.TEMPLATE && TripSeeder.AUTHOR_ID.equals(ownerId);
    }

    public LocalDate getStartDate() {
        return startDate;
    }

    public void setStartDate(LocalDate startDate) {
        this.startDate = startDate;
    }

    public Visibility getVisibility() {
        return visibility;
    }

    public boolean isFeatured() {
        return featured;
    }

    public void setFeatured(boolean featured) {
        this.featured = featured;
    }

    public UUID getCoverPhotoId() {
        return coverPhotoId;
    }

    public UUID getSourceTripId() {
        return sourceTripId;
    }

    /** De qué viaje viene, si es una copia. */
    void setSourceTripId(UUID sourceTripId) {
        this.sourceTripId = sourceTripId;
    }

    public Long getVersion() {
        return version;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getDeletedAt() {
        return deletedAt;
    }

    public Instant getWithdrawnAt() {
        return withdrawnAt;
    }

    void setWithdrawnAt(Instant withdrawnAt) {
        this.withdrawnAt = withdrawnAt;
    }

    public boolean isTrashed() {
        return deletedAt != null;
    }

    public List<Chapter> getChapters() {
        return chapters;
    }
}
