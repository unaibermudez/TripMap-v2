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
    private final UserIdentityRepository identities;
    private final PasswordEncoder encoder;
    private final EmailTokens tokens;
    private final AccountEmails emails;
    private final RefreshTokenRepository refreshTokens;
    private final RefreshTokenService sessions;
    private final Usernames usernames;
    private final McpConnections mcpConnections;
    private final TransactionTemplate tx;

    /**
     * Hash contra el que se comprueba la contraseña cuando no hay hash real
     * (email inexistente o cuenta solo con Google), para que el login tarde
     * lo mismo y el tiempo no revele qué emails existen.
     */
    private final String decoyHash;

    AuthService(AppUserRepository users, UserIdentityRepository identities, PasswordEncoder encoder, EmailTokens tokens, AccountEmails emails,
            RefreshTokenRepository refreshTokens, RefreshTokenService sessions, Usernames usernames,
            McpConnections mcpConnections, PlatformTransactionManager transactionManager) {
        this.users = users;
        this.identities = identities;
        this.encoder = encoder;
        this.tokens = tokens;
        this.emails = emails;
        this.refreshTokens = refreshTokens;
        this.sessions = sessions;
        this.usernames = usernames;
        this.mcpConnections = mcpConnections;
        this.tx = new TransactionTemplate(transactionManager);
        this.decoyHash = encoder.encode(UUID.randomUUID().toString());
    }

    /**
     * Da de alta la cuenta si el email no existe y encola el correo de
     * verificación. Si ya existe no lo dice (ADR 0004); el hash se calcula
     * igual en los dos casos.
     *
     * <p>El username sí puede decir que está ocupado, y no debe servir para
     * averiguar lo del email. Por eso con un email existente también se
     * comprueba, con los mismos errores, y se aparta para esa cuenta: si
     * quedara libre, bastaría con volver a pedirlo para saber que el alta no
     * se hizo.
     */
    void register(Credentials.RegisterRequest request) {
        String hash = encoder.encode(request.password());
        try {
            createOrHold(request, hash);
        } catch (DataIntegrityViolationException e) {
            // Otra alta con el mismo email ganó la carrera y ya está confirmada: ahora es un email existente.
            createOrHold(request, hash);
        }
    }

    /** La cuenta, su username y su correo van juntos. */
    private void createOrHold(Credentials.RegisterRequest request, String hash) {
        tx.executeWithoutResult(status -> {
            Optional<AppUser> existing = users.findByEmail(request.email());
            if (existing.isPresent()) {
                usernames.hold(existing.get().getId(), request.username());
                return;
            }
            AppUser user = users.saveAndFlush(new AppUser(request.email(), hash));
            usernames.claim(user.getId(), request.username());
            user.changeProfile(request.username(), request.displayName());
            emails.enqueue(user.getId(), EmailTokens.Purpose.VERIFY_EMAIL);
        });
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

    /**
     * Verifica el email solo si quien abre el enlace tiene abierta una sesión
     * de esa misma cuenta ({@code sessionCookie}, el refresh de la cookie).
     * La contraseña se fijó sin demostrar el email: la pudo poner otra persona
     * con el email ajeno. Con la sesión, quien conoce la contraseña y quien
     * recibe el correo son el mismo, y la contraseña puede seguir valiendo.
     * Sin ella no se verifica nada y el token no se gasta: el dueño del email
     * que no creó la cuenta la recupera restableciendo la contraseña o
     * entrando con Google, y los dos caminos descartan la contraseña ajena.
     */
    void verifyEmail(String token, String sessionCookie) {
        Optional<UUID> sessionUser = sessions.activeSessionUser(sessionCookie);
        tx.executeWithoutResult(status -> {
            UUID userId = tokens.consume(token, EmailTokens.Purpose.VERIFY_EMAIL)
                    .orElseThrow(InvalidEmailTokenException::new);
            if (!sessionUser.equals(Optional.of(userId))) {
                // Deshace el consumo: el dueño puede entrar y volver a abrir el mismo enlace.
                throw new VerificationNeedsSessionException();
            }
            users.findById(userId).orElseThrow(InvalidEmailTokenException::new).markEmailVerified(Instant.now());
        });
    }

    /**
     * Encola el correo para restablecer la contraseña. No dice si la cuenta
     * existe ni de qué tipo: quien llama responde igual en todos los casos. Una
     * cuenta que solo entra con Google no recibe restablecimiento sino un aviso
     * que le recuerda entrar con Google; las desactivadas no reciben nada.
     */
    void requestPasswordReset(String email) {
        tx.executeWithoutResult(status -> users.findByEmail(email).filter(user -> !user.isDisabled())
                .ifPresent(user -> {
                    if (user.getPasswordHash() != null) {
                        emails.enqueue(user.getId(), EmailTokens.Purpose.RESET_PASSWORD);
                    } else if (identities.existsByUserIdAndProvider(user.getId(), UserIdentity.Provider.GOOGLE)) {
                        emails.enqueueSignInWithGoogle(user.getId());
                    }
                }));
    }

    /**
     * Pone la contraseña nueva, cierra todas las sesiones de la cuenta y
     * desconecta sus asistentes: si alguien había entrado con la vieja, deja de
     * poder renovar. Devuelve el
     * usuario para que quien llama le abra una sesión nueva, después de que
     * esta transacción (y con ella la revocación) se haya confirmado. Una
     * cuenta desactivada no pasa de aquí, igual que en {@link #login}.
     */
    AppUser resetPassword(Credentials.NewPasswordRequest request) {
        // Argon2 fuera de la transacción: tarda y no necesita la base.
        String hash = encoder.encode(request.password());
        return tx.execute(status -> {
            UUID userId = tokens.consume(request.token(), EmailTokens.Purpose.RESET_PASSWORD)
                    .orElseThrow(InvalidEmailTokenException::new);
            AppUser user = users.findById(userId).filter(u -> !u.isDisabled())
                    .orElseThrow(InvalidEmailTokenException::new);
            user.changePassword(hash);
            // El enlace demuestra que el email es suyo, y la contraseña la acaba de poner esa persona.
            user.markEmailVerified(Instant.now());
            refreshTokens.revokeAllForUser(userId, Instant.now());
            mcpConnections.revokeAll(userId);
            return user;
        });
    }

    /** Enlace de verificación válido abierto sin una sesión de su cuenta. */
    static class VerificationNeedsSessionException extends RuntimeException {

        VerificationNeedsSessionException() {
            super("Entra con tu cuenta en este navegador y vuelve a abrir el enlace para confirmar el correo.", null,
                    false, false);
        }
    }

    static class InvalidCredentialsException extends RuntimeException {

        InvalidCredentialsException() {
            super("Correo o contraseña incorrectos", null, false, false);
        }
    }

    /** Token que no existe, de otro propósito, ya usado o caducado: el mismo error para todos. */
    static class InvalidEmailTokenException extends RuntimeException {

        InvalidEmailTokenException() {
            super("El enlace no es válido o ha caducado. Pide uno nuevo.", null, false, false);
        }
    }
}
