package com.unaibermudez.tripmap.identity;

import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

@Service
class AuthService {

    private final AppUserRepository users;
    private final PasswordEncoder encoder;

    /**
     * Hash contra el que se comprueba la contraseña cuando no hay hash real
     * (email inexistente o cuenta solo con Google), para que el login tarde
     * lo mismo y el tiempo no revele qué emails existen.
     */
    private final String decoyHash;

    AuthService(AppUserRepository users, PasswordEncoder encoder) {
        this.users = users;
        this.encoder = encoder;
        this.decoyHash = encoder.encode(UUID.randomUUID().toString());
    }

    /**
     * Da de alta la cuenta si el email no existe. Si ya existe no hace nada y
     * no lo dice (ADR 0004); el hash se calcula igual en los dos casos.
     */
    void register(Credentials.RegisterRequest request) {
        String hash = encoder.encode(request.password());
        if (users.findByEmail(request.email()).isPresent()) {
            return;
        }
        try {
            users.saveAndFlush(new AppUser(request.email(), hash));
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

    static class InvalidCredentialsException extends RuntimeException {

        InvalidCredentialsException() {
            super("Email o contraseña incorrectos", null, false, false);
        }
    }
}
