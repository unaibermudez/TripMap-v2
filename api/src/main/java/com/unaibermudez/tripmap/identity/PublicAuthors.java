package com.unaibermudez.tripmap.identity;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Quién puede aparecer como autor en la parte pública: una cuenta activa, con el correo verificado y con
 * username. Sin verificar no aparece, porque un perfil que responde tras un alta delataría que el correo
 * no tenía cuenta (ADR 0004). No sale ni el correo ni nada más de la cuenta.
 */
@Service
@Transactional(readOnly = true)
public class PublicAuthors {

    /** {@code userId} es para cruzar con los datos de otros módulos; no se publica. */
    public record PublicAuthor(UUID userId, String username, String displayName) {
    }

    private final AppUserRepository users;

    PublicAuthors(AppUserRepository users) {
        this.users = users;
    }

    /** Sin distinguir mayúsculas. Los nombres antiguos o apartados no encuentran a nadie. */
    public Optional<PublicAuthor> findByUsername(String username) {
        String normalized = Usernames.normalize(username);
        // Lo que no puede ser un username no llega a la base.
        if (normalized == null || !normalized.matches(Usernames.PATTERN)) {
            return Optional.empty();
        }
        return users.findByUsername(normalized).filter(PublicAuthors::isListed).map(PublicAuthors::author);
    }

    public Optional<PublicAuthor> findById(UUID userId) {
        return users.findById(userId).filter(PublicAuthors::isListed).map(PublicAuthors::author);
    }

    /** Los que se pueden enseñar de {@code userIds}, por id, en una sola consulta. */
    public Map<UUID, PublicAuthor> findByIds(Collection<UUID> userIds) {
        return users.findAllById(userIds).stream().filter(PublicAuthors::isListed).map(PublicAuthors::author)
                .collect(Collectors.toMap(PublicAuthor::userId, Function.identity()));
    }

    private static boolean isListed(AppUser user) {
        return !user.isDisabled() && user.getEmailVerifiedAt() != null && user.getUsername() != null;
    }

    private static PublicAuthor author(AppUser user) {
        return new PublicAuthor(user.getId(), user.getUsername(), user.getDisplayName());
    }
}
