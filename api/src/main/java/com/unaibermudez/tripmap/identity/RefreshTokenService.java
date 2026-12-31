package com.unaibermudez.tripmap.identity;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Los refresh: tokens opacos de 256 bits que solo se guardan como SHA-256,
 * rotados en cada uso y agrupados por familia (una familia, una sesión).
 * Presentar un token ya rotado fuera de la ventana de gracia es una
 * reutilización: alguien tiene una copia, así que se revoca la familia entera.
 */
@Service
class RefreshTokenService {

    /** Cuánto se guardan los caducados antes de borrarlos, por si hace falta investigar una sesión. */
    static final Duration RETENTION = Duration.ofDays(7);

    private static final Logger log = LoggerFactory.getLogger(RefreshTokenService.class);

    private final SecureRandom random = new SecureRandom();
    private final RefreshTokenRepository tokens;
    private final AppUserRepository users;
    private final RefreshTokenProperties properties;

    RefreshTokenService(RefreshTokenRepository tokens, AppUserRepository users, RefreshTokenProperties properties) {
        this.tokens = tokens;
        this.users = users;
        this.properties = properties;
    }

    /** Un token emitido: el valor que va en la cookie y lo que le queda de vida. */
    record Issued(String value, UUID familyId, Duration maxAge) {
    }

    sealed interface Rotation {
    }

    record Rotated(AppUser user, Issued token) implements Rotation {
    }

    /**
     * El token no vale. {@code clearCookie} es false solo en la ventana de
     * gracia: la cookie del navegador ya puede ser la nueva, que ha puesto la
     * renovación que ganó, y borrarla cerraría la sesión.
     */
    record Rejected(boolean clearCookie) implements Rotation {
    }

    @Transactional
    Issued startFamily(UUID userId) {
        Instant now = Instant.now();
        String value = newValue();
        RefreshToken token = tokens.save(RefreshToken.startFamily(userId, hash(value), properties, now));
        return new Issued(value, token.getFamilyId(), Duration.between(now, token.getExpiresAt()));
    }

    @Transactional
    Rotation rotate(String value) {
        Instant now = Instant.now();
        Optional<RefreshToken> found = tokens.findForUpdate(hash(value));
        if (found.isEmpty()) {
            return new Rejected(true);
        }
        RefreshToken token = found.get();
        if (token.isRevoked()) {
            if (!token.wasRotated()) {
                return new Rejected(true);
            }
            if (token.getRevokedAt().isAfter(now.minus(properties.reuseGrace()))) {
                return new Rejected(false);
            }
            log.warn("Reutilización de un refresh ya rotado: se revoca la familia {}", token.getFamilyId());
            tokens.revokeFamily(token.getFamilyId(), now);
            return new Rejected(true);
        }
        if (token.isExpired(now)) {
            return new Rejected(true);
        }
        Optional<AppUser> user = users.findById(token.getUserId()).filter(u -> !u.isDisabled());
        if (user.isEmpty()) {
            tokens.revokeFamily(token.getFamilyId(), now);
            return new Rejected(true);
        }
        String successorValue = newValue();
        RefreshToken successor = tokens.save(token.successor(hash(successorValue), properties, now));
        token.markReplaced(successor.getId(), now);
        Duration maxAge = Duration.between(now, successor.getExpiresAt());
        return new Rotated(user.get(), new Issued(successorValue, successor.getFamilyId(), maxAge));
    }

    /**
     * El usuario de una sesión viva (ni revocada ni caducada) de una cuenta no
     * desactivada, sin rotarla. Vacío sin cookie o si no vale.
     */
    @Transactional(readOnly = true)
    Optional<UUID> activeSessionUser(String value) {
        if (value == null || value.isBlank()) {
            return Optional.empty();
        }
        Instant now = Instant.now();
        return tokens.findByTokenHash(hash(value))
                .filter(token -> !token.isRevoked() && !token.isExpired(now))
                .map(RefreshToken::getUserId)
                .filter(userId -> users.findById(userId).filter(user -> !user.isDisabled()).isPresent());
    }

    /** Cierra la sesión del token, esté en el estado que esté. Un token desconocido no hace nada. */
    @Transactional
    void revokeFamily(String value) {
        tokens.findByTokenHash(hash(value))
                .ifPresent(token -> tokens.revokeFamily(token.getFamilyId(), Instant.now()));
    }

    @Scheduled(cron = "0 30 4 * * *")
    @Transactional
    void purgeExpired() {
        int deleted = tokens.deleteExpiredBefore(Instant.now().minus(RETENTION));
        if (deleted > 0) {
            log.info("Borrados {} refresh caducados", deleted);
        }
    }

    private String newValue() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
