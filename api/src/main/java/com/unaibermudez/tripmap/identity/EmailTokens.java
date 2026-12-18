package com.unaibermudez.tripmap.identity;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Los tokens que van en los correos: 256 bits aleatorios en base64url, de un
 * solo uso, con caducidad y con su propósito. Solo se guarda su SHA-256, y se
 * buscan por él: comparar el hash en la base no da pistas de tiempo sobre el
 * token, así que no hace falta una comparación en tiempo constante aparte.
 */
@Service
class EmailTokens {

    enum Purpose {
        VERIFY_EMAIL(Duration.ofHours(48)),
        RESET_PASSWORD(Duration.ofHours(1)),
        /** Aviso de que la cuenta entra con Google: no lleva token, así que no tiene caducidad. */
        SIGN_IN_WITH_GOOGLE(null);

        private final Duration ttl;

        Purpose(Duration ttl) {
            this.ttl = ttl;
        }
    }

    private static final Logger log = LoggerFactory.getLogger(EmailTokens.class);

    private final SecureRandom random = new SecureRandom();
    private final JdbcTemplate jdbc;

    EmailTokens(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Un token nuevo para el usuario; los anteriores sin usar del mismo propósito dejan de valer. */
    @Transactional
    String issue(UUID userId, Purpose purpose) {
        // Dos emisiones simultáneas para el mismo usuario se ejecutan una tras otra: solo queda un token vivo.
        jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", userId);
        jdbc.update("DELETE FROM email_token WHERE user_id = ? AND purpose = ? AND used_at IS NULL", userId,
                purpose.name());
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String value = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        jdbc.update("""
                INSERT INTO email_token (id, user_id, purpose, token_hash, expires_at)
                VALUES (?, ?, ?, ?, ?)""", UUID.randomUUID(), userId, purpose.name(), RefreshTokenService.hash(value),
                Timestamp.from(Instant.now().plus(purpose.ttl)));
        return value;
    }

    /**
     * Gasta el token y devuelve su usuario. En una sola sentencia: dos usos
     * simultáneos no pueden ganar los dos. Vacío si no existe, es de otro
     * propósito, ya se usó o ha caducado, sin distinguir entre los casos.
     */
    @Transactional
    Optional<UUID> consume(String value, Purpose purpose) {
        List<UUID> users = jdbc.queryForList("""
                UPDATE email_token SET used_at = now()
                WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > now()
                RETURNING user_id""", UUID.class, RefreshTokenService.hash(value), purpose.name());
        return users.stream().findFirst();
    }

    @Scheduled(cron = "0 40 4 * * *")
    @Transactional
    void purgeExpired() {
        int deleted = jdbc.update("DELETE FROM email_token WHERE expires_at < ?",
                Timestamp.from(Instant.now().minus(RefreshTokenService.RETENTION)));
        if (deleted > 0) {
            log.info("Borrados {} tokens de correo caducados", deleted);
        }
    }
}
