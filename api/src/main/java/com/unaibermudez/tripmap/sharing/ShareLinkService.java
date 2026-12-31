package com.unaibermudez.tripmap.sharing;

import com.unaibermudez.tripmap.trips.TripAccessRevoked;
import com.unaibermudez.tripmap.trips.TripLinks;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.media.Schema.RequiredMode;
import jakarta.validation.constraints.NotNull;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.server.ResponseStatusException;

/**
 * Crea, lista, revoca y resuelve enlaces compartidos. El token son 256 bits
 * aleatorios en base64url y solo se guarda su SHA-256 ({@code ADR 0007}).
 * La autorización de quién gestiona los enlaces de un viaje es de quien llama: {@link ShareLinkController} para la
 * web y {@link OwnedShareLinks} para los asistentes.
 */
@Service
@Transactional
class ShareLinkService implements TripLinks {

    /** Enlaces activos por viaje: un tope para que la lista de la pantalla no crezca sin fin. */
    static final int MAX_ACTIVE = 20;

    /** 32 bytes en base64url sin relleno. */
    private static final Pattern TOKEN_FORMAT = Pattern.compile("[A-Za-z0-9_-]{43}");

    enum Expiry {
        DAYS_7(Duration.ofDays(7)), DAYS_30(Duration.ofDays(30)), NEVER(null);

        private final Duration ttl;

        Expiry(Duration ttl) {
            this.ttl = ttl;
        }
    }

    @Schema(name = "CreateShareLinkRequest")
    record CreateShareLinkRequest(@Schema(requiredMode = RequiredMode.REQUIRED) @NotNull Expiry expiry) {
    }

    @Schema(name = "ShareLink", description = "Un enlace compartido, sin su token (que solo se enseña al crearlo).")
    record ShareLinkView(
            @Schema(requiredMode = RequiredMode.REQUIRED) UUID id,
            @Schema(requiredMode = RequiredMode.REQUIRED) ShareLink.Status status,
            @Schema(requiredMode = RequiredMode.REQUIRED) Instant createdAt,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true, description = "Nulo si no caduca.")
            Instant expiresAt,
            @Schema(requiredMode = RequiredMode.REQUIRED, nullable = true) Instant revokedAt) {

        static ShareLinkView of(ShareLink link, Instant now) {
            return new ShareLinkView(link.getId(), link.status(now), link.getCreatedAt(), link.getExpiresAt(),
                    link.getRevokedAt());
        }
    }

    @Schema(name = "CreatedShareLink")
    record CreatedShareLink(
            @Schema(requiredMode = RequiredMode.REQUIRED) ShareLinkView link,
            @Schema(requiredMode = RequiredMode.REQUIRED,
                    description = "Va en la dirección `/s/{token}`. No se puede volver a pedir.") String token) {
    }

    private final SecureRandom random = new SecureRandom();
    private final ShareLinkRepository links;

    ShareLinkService(ShareLinkRepository links) {
        this.links = links;
    }

    CreatedShareLink create(UUID tripId, Expiry expiry) {
        Instant now = Instant.now();
        if (links.countActive(tripId, now) >= MAX_ACTIVE) {
            ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                    "Este viaje ya tiene " + MAX_ACTIVE + " enlaces activos. Revoca alguno para crear otro.");
            problem.setTitle("Demasiados enlaces");
            problem.setProperty("limit", MAX_ACTIVE);
            throw new ErrorResponseException(HttpStatus.CONFLICT, problem, null);
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Instant expiresAt = expiry.ttl == null ? null : now.plus(expiry.ttl);
        ShareLink link = links.saveAndFlush(new ShareLink(tripId, hash(token), expiresAt, now));
        return new CreatedShareLink(ShareLinkView.of(link, now), token);
    }

    @Transactional(readOnly = true)
    List<ShareLinkView> list(UUID tripId) {
        Instant now = Instant.now();
        return links.findByTripIdOrderByCreatedAtDescIdAsc(tripId).stream()
                .map(link -> ShareLinkView.of(link, now)).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public boolean anyActive(UUID tripId) {
        return links.countActive(tripId, Instant.now()) > 0;
    }

    /** Revocar uno ya revocado o caducado no es un error: el resultado es el que se pedía. */
    void revoke(UUID tripId, UUID linkId) {
        links.revoke(linkId, tripId, Instant.now());
        if (!links.existsByIdAndTripId(linkId, tripId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Enlace no encontrado");
        }
    }

    /** Revoca todos los del viaje. Devuelve cuántos seguían activos. */
    int revokeAll(UUID tripId) {
        Instant now = Instant.now();
        int active = (int) links.countActive(tripId, now);
        links.revokeAllOf(tripId, now);
        return active;
    }

    /** En la misma transacción que manda el viaje a la papelera o lo restaura: o las dos cosas o ninguna. */
    @EventListener
    void onAccessRevoked(TripAccessRevoked event) {
        links.revokeAllOf(event.tripId(), Instant.now());
    }

    /** El enlace del token, si el enlace existe y ni está revocado ni ha caducado. */
    @Transactional(readOnly = true)
    Optional<ShareLink> resolve(String token) {
        if (!TOKEN_FORMAT.matcher(token).matches()) {
            return Optional.empty();
        }
        Instant now = Instant.now();
        return links.findByTokenHash(hash(token))
                .filter(link -> link.status(now) == ShareLink.Status.ACTIVE);
    }

    /** El viaje de un enlace que ni está revocado ni ha caducado. */
    @Transactional(readOnly = true)
    Optional<UUID> activeTrip(UUID linkId) {
        Instant now = Instant.now();
        return links.findById(linkId)
                .filter(link -> link.status(now) == ShareLink.Status.ACTIVE)
                .map(ShareLink::getTripId);
    }

    static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
