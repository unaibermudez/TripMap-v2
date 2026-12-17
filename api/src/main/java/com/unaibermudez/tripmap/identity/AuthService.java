package com.unaibermudez.tripmap.identity;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class AuthService {

    private final AppUserRepository users;
    private final PasswordEncoder encoder;
    private final EmailTokens tokens;
    private final AccountEmails emails;
    private final RefreshTokenRepository refreshTokens;
    private final TransactionTemplate tx;

    /**
     * Hash contra el que se comprueba la contraseña cuando no hay hash real
     * (email inexistente o cuenta solo con Google), para que el login tarde
     * lo mismo y el tiempo no revele qué emails existen.
     */
    private final String decoyHash;

    AuthService(AppUserRepository users, PasswordEncoder encoder, EmailTokens tokens, AccountEmails emails,
            RefreshTokenRepository refreshTokens, PlatformTransactionManager transactionManager) {
        this.users = users;
        this.encoder = encoder;
        this.tokens = tokens;
        this.emails = emails;
        this.refreshTokens = refreshTokens;
        this.tx = new TransactionTemplate(transactionManager);
        this.decoyHash = encoder.encode(UUID.randomUUID().toString());
    }

    /**
     * Da de alta la cuenta si el email no existe y encola el correo de
     * verificación. Si ya existe no hace nada y no lo dice (ADR 0004); el hash
     * se calcula igual en los dos casos.
     */
    void register(Credentials.RegisterRequest request) {
        String hash = encoder.encode(request.password());
        if (users.findByEmail(request.email()).isPresent()) {
            return;
        }
        try {
            // La cuenta y su correo van juntos. La excepción se coge fuera: dentro, la transacción
            // ya estaría marcada para deshacerse y el commit fallaría.
            tx.executeWithoutResult(status -> {
                AppUser user = users.saveAndFlush(new AppUser(request.email(), hash));
                emails.enqueue(user.getId(), EmailTokens.Purpose.VERIFY_EMAIL);
            });
        } catch (DataIntegrityViolationException e) {
            // Otra alta con el mismo email ganó la carrera: mismo caso que el email existente.
        }
    }

    AppUser login(Credentials.LoginRequest request) {
        Optional<AppUser> user = users.findByEmail(request.email());
        String hash = user.map(AppUser::getPasswordHash).orElse(null);
        boolean matches = encoder.matches(request.password(), hash != null ? hash : decoyHash);
        if (hash == null || !matches || user.get().isDisabled()) {
            throw new InvalidCredentialsException();
        }
        return user.get();
    }

    /** Vuelve a mandar el correo de verificación, si la cuenta aún no lo está. */
    void resendVerification(UUID userId) {
        tx.executeWithoutResult(status -> users.findById(userId)
                .filter(user -> user.getEmailVerifiedAt() == null && !user.isDisabled())
                .ifPresent(user -> emails.enqueue(user.getId(), EmailTokens.Purpose.VERIFY_EMAIL)));
    }

    void verifyEmail(String token) {
        tx.executeWithoutResult(status -> {
            UUID userId = tokens.consume(token, EmailTokens.Purpose.VERIFY_EMAIL)
                    .orElseThrow(InvalidEmailTokenException::new);
            users.findById(userId).orElseThrow(InvalidEmailTokenException::new).markEmailVerified(Instant.now());
        });
    }

    /**
     * Encola el correo para restablecer la contraseña. No dice si la cuenta
     * existe: quien llama responde igual en todos los casos. Las cuentas sin
     * contraseña (solo Google) y las desactivadas no reciben nada.
     */
    void requestPasswordReset(String email) {
        tx.executeWithoutResult(status -> users.findByEmail(email)
                .filter(user -> user.getPasswordHash() != null && !user.isDisabled())
                .ifPresent(user -> emails.enqueue(user.getId(), EmailTokens.Purpose.RESET_PASSWORD)));
    }

    /**
     * Pone la contraseña nueva y cierra todas las sesiones de la cuenta: si
     * alguien había entrado con la vieja, deja de poder renovar. No abre sesión;
     * después se entra con {@code /login}.
     */
    void resetPassword(Credentials.NewPasswordRequest request) {
        // Argon2 fuera de la transacción: tarda y no necesita la base.
        String hash = encoder.encode(request.password());
        tx.executeWithoutResult(status -> {
            UUID userId = tokens.consume(request.token(), EmailTokens.Purpose.RESET_PASSWORD)
                    .orElseThrow(InvalidEmailTokenException::new);
            AppUser user = users.findById(userId).filter(u -> !u.isDisabled())
                    .orElseThrow(InvalidEmailTokenException::new);
            user.changePassword(hash);
            refreshTokens.revokeAllForUser(userId, Instant.now());
        });
    }

    static class InvalidCredentialsException extends RuntimeException {

        InvalidCredentialsException() {
            super("Email o contraseña incorrectos", null, false, false);
        }
    }

    /** Token que no existe, de otro propósito, ya usado o caducado: el mismo error para todos. */
    static class InvalidEmailTokenException extends RuntimeException {

        InvalidEmailTokenException() {
            super("El enlace no es válido o ha caducado. Pide uno nuevo.", null, false, false);
        }
    }
}
