package com.unaibermudez.tripmap.sharing;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.Persistable;

/** Un enlace compartido. La FK al viaje es solo de base de datos: este módulo no conoce la entidad {@code Trip}. */
@Entity
@Table(name = "share_link")
class ShareLink implements Persistable<UUID> {

    enum Status { ACTIVE, EXPIRED, REVOKED }

    @Id
    private UUID id;

    @Column(nullable = false, updatable = false)
    private UUID tripId;

    @Column(nullable = false, updatable = false)
    private String tokenHash;

    @Column(updatable = false)
    private Instant expiresAt;

    private Instant revokedAt;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    /** El id lo pone la aplicación: sin esto, {@code save} haría un SELECT antes de cada INSERT. */
    @Transient
    private boolean isNew;

    protected ShareLink() {
    }

    ShareLink(UUID tripId, String tokenHash, Instant expiresAt, Instant now) {
        this.id = UUID.randomUUID();
        this.tripId = tripId;
        this.tokenHash = tokenHash;
        this.expiresAt = expiresAt;
        this.createdAt = now;
        this.isNew = true;
    }

    Status status(Instant now) {
        if (revokedAt != null) {
            return Status.REVOKED;
        }
        return expiresAt != null && !expiresAt.isAfter(now) ? Status.EXPIRED : Status.ACTIVE;
    }

    @Override
    public UUID getId() {
        return id;
    }

    @Override
    public boolean isNew() {
        return isNew;
    }

    UUID getTripId() {
        return tripId;
    }

    Instant getExpiresAt() {
        return expiresAt;
    }

    Instant getRevokedAt() {
        return revokedAt;
    }

    Instant getCreatedAt() {
        return createdAt;
    }
}
