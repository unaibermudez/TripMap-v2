package com.unaibermudez.tripmap.identity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.CreationTimestamp;

/** Una cuenta externa (de momento solo Google) vinculada a un usuario, identificada por su {@code sub}. */
@Entity
@Table(name = "user_identity")
class UserIdentity {

    enum Provider {
        GOOGLE
    }

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Provider provider;

    @Column(nullable = false)
    private String subject;

    private String emailAtSignup;

    @CreationTimestamp
    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    protected UserIdentity() {
    }

    Provider getProvider() {
        return provider;
    }

    UserIdentity(UUID userId, Provider provider, String subject, String emailAtSignup) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.provider = provider;
        this.subject = subject;
        this.emailAtSignup = emailAtSignup;
    }

    UUID getUserId() {
        return userId;
    }
}
