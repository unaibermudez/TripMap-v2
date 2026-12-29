package com.unaibermudez.tripmap.identity;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Lo que una persona puede hacer con sus propios datos: llevárselos y borrarlos. */
@Service
class AccountService {

    private final AppUserRepository users;
    private final UserIdentityRepository identities;
    private final PasswordEncoder encoder;
    private final Usernames usernames;
    private final ApplicationEventPublisher events;
    private final List<AccountDataContributor> contributors;

    AccountService(AppUserRepository users, UserIdentityRepository identities, PasswordEncoder encoder,
            Usernames usernames, ApplicationEventPublisher events, List<AccountDataContributor> contributors) {
        this.users = users;
        this.identities = identities;
        this.encoder = encoder;
        this.usernames = usernames;
        this.events = events;
        this.contributors = contributors;
    }

    @Transactional(readOnly = true)
    Map<String, Object> export(UUID userId) {
        AppUser user = require(userId);
        Map<String, Object> account = new LinkedHashMap<>();
        account.put("id", user.getId());
        account.put("email", user.getEmail());
        account.put("emailVerified", user.getEmailVerifiedAt() != null);
        account.put("username", user.getUsername());
        account.put("displayName", user.getDisplayName());
        account.put("formerUsernames", usernames.former(userId));
        account.put("createdAt", user.getCreatedAt());
        account.put("hasPassword", user.getPasswordHash() != null);
        account.put("linkedProviders", identities.findByUserId(userId).stream()
                .map(identity -> identity.getProvider().name()).toList());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("exportedAt", Instant.now());
        out.put("account", account);
        contributors.forEach(contributor -> out.put(contributor.section(), contributor.export(userId)));
        return out;
    }

    /** Pone el username y el nombre visible. El username anterior sigue siendo de la cuenta. */
    @Transactional
    AppUser updateProfile(UUID userId, String username, String displayName) {
        AppUser user = users.findForUpdate(userId).orElseThrow(AccountService::gone);
        usernames.claim(userId, username);
        user.changeProfile(username, displayName);
        return user;
    }

    /**
     * Borra la cuenta y, por las FK en cascada, sus viajes, tramos, enlaces, sesiones y usernames. Pide escribir el
     * email y, si la cuenta tiene contraseña, la contraseña: con solo el token de acceso no basta.
     */
    @Transactional
    void delete(UUID userId, String email, String password) {
        AppUser user = require(userId);
        if (email == null || !user.getEmail().equalsIgnoreCase(email.strip())) {
            throw forbidden("El correo no coincide con el de la cuenta.");
        }
        if (user.getPasswordHash() != null
                && (password == null || !encoder.matches(password, user.getPasswordHash()))) {
            throw forbidden("La contraseña no es correcta.");
        }
        users.delete(user);
        users.flush();
        events.publishEvent(new AccountDeleted(userId));
    }

    private AppUser require(UUID userId) {
        Optional<AppUser> user = users.findById(userId);
        // El token de acceso sigue siendo válido unos minutos aunque la cuenta ya no exista.
        return user.orElseThrow(AccountService::gone);
    }

    private static ResponseStatusException gone() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "La cuenta ya no existe");
    }

    private static ResponseStatusException forbidden(String reason) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, reason);
    }
}
