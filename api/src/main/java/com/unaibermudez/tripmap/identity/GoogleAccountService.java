package com.unaibermudez.tripmap.identity;

import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Decide a qué usuario corresponde una cuenta de Google. La identidad se busca
 * siempre por el {@code sub}, nunca por el email; el email solo sirve para
 * vincular por primera vez, y solo si Google lo da por verificado. Si no,
 * cualquiera que pusiera en Google el email de otro entraría en su cuenta.
 */
@Service
class GoogleAccountService {

    private final UserIdentityRepository identities;
    private final AppUserRepository users;
    private final RegistrationProperties registration;
    private final RefreshTokenRepository refreshTokens;
    private final Usernames usernames;
    private final McpConnections mcpConnections;

    GoogleAccountService(UserIdentityRepository identities, AppUserRepository users,
            RegistrationProperties registration, RefreshTokenRepository refreshTokens,
            Usernames usernames, McpConnections mcpConnections) {
        this.identities = identities;
        this.users = users;
        this.registration = registration;
        this.refreshTokens = refreshTokens;
        this.usernames = usernames;
        this.mcpConnections = mcpConnections;
    }

    @Transactional
    AppUser resolve(OidcUser google) {
        String subject = google.getSubject();
        if (subject == null || subject.isBlank()) {
            throw new GoogleLoginException(GoogleLoginException.OAUTH_FAILED);
        }
        Optional<UserIdentity> identity = identities.findByProviderAndSubject(UserIdentity.Provider.GOOGLE, subject);
        if (identity.isPresent()) {
            AppUser user = users.findById(identity.get().getUserId())
                    .orElseThrow(() -> new GoogleLoginException(GoogleLoginException.OAUTH_FAILED));
            return requireEnabled(user);
        }

        // A partir de aquí se crea una identidad nueva: hace falta un email que Google haya verificado.
        String email = google.getEmail();
        if (email == null || email.isBlank() || !Boolean.TRUE.equals(google.getEmailVerified())) {
            throw new GoogleLoginException(GoogleLoginException.EMAIL_NOT_VERIFIED);
        }
        email = email.strip().toLowerCase(Locale.ROOT);
        Instant now = Instant.now();
        // Bloqueada desde la primera lectura: un PUT /me/profile a la vez cambiaría el username entre que se lee
        // y que se libera, y el login fallaría por la FK.
        AppUser user = users.findIdByEmail(email).flatMap(users::findForUpdate).orElse(null);
        if (user == null) {
            if (!registration.enabled()) {
                throw new GoogleLoginException(GoogleLoginException.REGISTRATION_CLOSED);
            }
            user = users.save(AppUser.verifiedWithoutPassword(email, now));
        } else {
            requireEnabled(user);
            // Un Google distinto en una cuenta que ya tiene el suyo no se vincula: dos personas
            // con acceso a la misma cuenta, y la segunda sin que la primera lo haya decidido.
            if (identities.existsByUserIdAndProvider(user.getId(), UserIdentity.Provider.GOOGLE)) {
                throw new GoogleLoginException(GoogleLoginException.ACCOUNT_CONFLICT);
            }
            boolean unverified = user.getEmailVerifiedAt() == null;
            if (unverified) {
                // Esa cuenta se creó con contraseña sin que nadie demostrara que el email es suyo:
                // pudo registrarla otra persona antes de que su dueño entrara con Google. Se
                // descartan la contraseña, las sesiones, los asistentes conectados y el nombre
                // público que ya tuviera, que elegirá su dueño.
                user.clearPassword();
                user.clearProfile();
                users.flush();
                usernames.releaseAll(user.getId());
            }
            user.markEmailVerified(now);
            if (unverified) {
                // Al final: la consulta vuelca los cambios de arriba y vacía el contexto de persistencia.
                refreshTokens.revokeAllForUser(user.getId(), now);
                mcpConnections.revokeAll(user.getId());
            }
        }
        identities.save(new UserIdentity(user.getId(), UserIdentity.Provider.GOOGLE, subject, email));
        return user;
    }

    private static AppUser requireEnabled(AppUser user) {
        if (user.isDisabled()) {
            throw new GoogleLoginException(GoogleLoginException.ACCOUNT_DISABLED);
        }
        return user;
    }

    /** {@code code} es estable: la web lo recibe en {@code /login?error=<code>} y pinta el mensaje. */
    static class GoogleLoginException extends RuntimeException {

        static final String REGISTRATION_CLOSED = "registration-closed";
        static final String EMAIL_NOT_VERIFIED = "email-not-verified";
        static final String ACCOUNT_DISABLED = "account-disabled";
        static final String OAUTH_FAILED = "oauth-failed";
        static final String ACCOUNT_CONFLICT = "account-conflict";

        private final String code;

        GoogleLoginException(String code) {
            super(code, null, false, false);
            this.code = code;
        }

        String code() {
            return code;
        }
    }
}
