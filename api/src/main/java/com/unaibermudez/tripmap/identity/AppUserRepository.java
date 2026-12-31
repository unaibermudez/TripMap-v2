package com.unaibermudez.tripmap.identity;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface AppUserRepository extends JpaRepository<AppUser, UUID> {

    /** Con {@code lower()} para que use el índice único {@code app_user_email_key}. */
    @Query("select u from AppUser u where lower(u.email) = lower(:email)")
    Optional<AppUser> findByEmail(String email);

    Optional<AppUser> findByUsername(String username);

    /** Solo el id: así la cuenta no entra en el contexto de persistencia antes de bloquearla. */
    @Query("select u.id from AppUser u where lower(u.email) = lower(:email)")
    Optional<UUID> findIdByEmail(String email);

    /** El usuario de una sesión (familia de refresh) sin cerrar ni caducar, si su cuenta sigue activa. */
    @Query("""
            select u from AppUser u where u.disabledAt is null and u.id in (select t.userId from RefreshToken t
                where t.familyId = :familyId and t.revokedAt is null and t.expiresAt > :now)""")
    Optional<AppUser> findByOpenSession(UUID familyId, Instant now);

    /** Con la fila bloqueada: dos cambios de perfil de la misma cuenta van uno detrás de otro. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from AppUser u where u.id = :id")
    Optional<AppUser> findForUpdate(UUID id);
}
