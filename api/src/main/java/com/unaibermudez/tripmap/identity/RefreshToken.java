package com.unaibermudez.tripmap.identity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.Persistable;

@Entity
@Table(name = "refresh_token")
class RefreshToken implements Persistable<UUID> {

    @Id
    private UUID id;

    @Column(nullable = false, updatable = false)
    private UUID userId;

    @Column(nullable = false, updatable = false)
    private String tokenHash;

    @Column(nullable = false, updatable = false)
    private UUID familyId;

    @Column(nullable = false, updatable = false)
    private Instant familyExpiresAt;

    @Column(nullable = false, updatable = false)
    private Instant expiresAt;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    private Instant revokedAt;

    private UUID replacedBy;

    /** El id lo pone la aplicación: sin esto, {@code save} haría un SELECT antes de cada INSERT. */
    @Transient
    private boolean isNew;

    protected RefreshToken() {
    }

    private RefreshToken(UUID userId, String tokenHash, UUID familyId, Instant familyExpiresAt, Instant expiresAt,
            Instant now) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.tokenHash = tokenHash;
        this.familyId = familyId;
        this.familyExpiresAt = familyExpiresAt;
        this.expiresAt = expiresAt.isBefore(familyExpiresAt) ? expiresAt : familyExpiresAt;
        this.createdAt = now;
        this.isNew = true;
    }

    /** El primer token de una sesión nueva. */
    static RefreshToken startFamily(UUID userId, String tokenHash, RefreshTokenProperties properties, Instant now) {
        return new RefreshToken(userId, tokenHash, UUID.randomUUID(), now.plus(properties.familyTtl()),
                now.plus(properties.ttl()), now);
    }

    /** El sucesor de este token: misma familia y nunca más allá de su vida absoluta. */
    RefreshToken successor(String tokenHash, RefreshTokenProperties properties, Instant now) {
        return new RefreshToken(userId, tokenHash, familyId, familyExpiresAt, now.plus(properties.ttl()), now);
    }

    void markReplaced(UUID successorId, Instant now) {
        this.revokedAt = now;
        this.replacedBy = successorId;
    }

    boolean isRevoked() {
        return revokedAt != null;
    }

    /** Revocado por rotación (tiene sucesor), no por logout ni por revocar la familia. */
    boolean wasRotated() {
        return replacedBy != null;
    }

    boolean isExpired(Instant now) {
        return !expiresAt.isAfter(now);
    }

    @Override
    public UUID getId() {
        return id;
    }

    @Override
    public boolean isNew() {
        return isNew;
    }

    UUID getUserId() {
        return userId;
    }

    UUID getFamilyId() {
        return familyId;
    }

    Instant getExpiresAt() {
        return expiresAt;
    }

    Instant getRevokedAt() {
        return revokedAt;
    }
}
