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
import org.hibernate.annotations.DynamicUpdate;

/**
 * {@code DynamicUpdate}: sin él, dos cambios simultáneos de la misma cuenta (verificar el email y cambiar de
 * username, por ejemplo) se pisarían, porque cada {@code UPDATE} escribe también lo que no ha cambiado.
 */
@Entity
@DynamicUpdate
@Table(name = "app_user")
public class AppUser {

    public enum Role {
        USER,
        ADMIN
    }

    @Id
    private UUID id;

    @Column(nullable = false)
    private String email;

    private String passwordHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Role role;

    private Instant emailVerifiedAt;

    private Instant disabledAt;

    /** Público. Null hasta que la persona lo elige; siempre uno de los suyos en {@code username_claim}. */
    private String username;

    /** Público. Null hasta que la persona lo elige. */
    private String displayName;

    @CreationTimestamp
    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    protected AppUser() {
    }

    public AppUser(String email, Role role) {
        this.id = UUID.randomUUID();
        this.email = email;
        this.role = role;
    }

    /** Alta con contraseña: {@code email} ya normalizado y {@code passwordHash} ya codificado. */
    AppUser(String email, String passwordHash) {
        this(email, Role.USER);
        this.passwordHash = passwordHash;
    }

    /** Alta con Google: sin contraseña y con el email ya verificado por Google. */
    static AppUser verifiedWithoutPassword(String email, Instant verifiedAt) {
        AppUser user = new AppUser(email, Role.USER);
        user.emailVerifiedAt = verifiedAt;
        return user;
    }

    /** {@code passwordHash} ya codificado. */
    void changePassword(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    /** Deja la cuenta sin contraseña: solo se entra con Google. */
    void clearPassword() {
        passwordHash = null;
    }

    void markEmailVerified(Instant at) {
        if (emailVerifiedAt == null) {
            emailVerifiedAt = at;
        }
    }

    void disable(Instant at) {
        if (disabledAt == null) {
            disabledAt = at;
        }
    }

    void enable() {
        disabledAt = null;
    }

    /** {@code username} ya concedido por {@link Usernames#claim}. */
    void changeProfile(String username, String displayName) {
        this.username = username;
        this.displayName = displayName;
    }

    void clearProfile() {
        username = null;
        displayName = null;
    }

    public boolean isDisabled() {
        return disabledAt != null;
    }

    public UUID getId() {
        return id;
    }

    public String getEmail() {
        return email;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public Role getRole() {
        return role;
    }

    public Instant getEmailVerifiedAt() {
        return emailVerifiedAt;
    }

    public Instant getDisabledAt() {
        return disabledAt;
    }

    public String getUsername() {
        return username;
    }

    public String getDisplayName() {
        return displayName;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
