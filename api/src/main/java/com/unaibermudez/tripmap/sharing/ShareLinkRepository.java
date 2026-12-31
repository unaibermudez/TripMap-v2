package com.unaibermudez.tripmap.sharing;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

interface ShareLinkRepository extends JpaRepository<ShareLink, UUID> {

    Optional<ShareLink> findByTokenHash(String tokenHash);

    List<ShareLink> findByTripIdOrderByCreatedAtDescIdAsc(UUID tripId);

    @Query("""
            select count(l) from ShareLink l
            where l.tripId = :tripId and l.revokedAt is null and (l.expiresAt is null or l.expiresAt > :now)""")
    long countActive(UUID tripId, Instant now);

    /** Revoca un enlace del viaje; 0 si no existe o ya estaba revocado. */
    @Modifying
    @Query("update ShareLink l set l.revokedAt = :now where l.id = :id and l.tripId = :tripId and l.revokedAt is null")
    int revoke(UUID id, UUID tripId, Instant now);

    @Modifying
    @Query("update ShareLink l set l.revokedAt = :now where l.tripId = :tripId and l.revokedAt is null")
    int revokeAllOf(UUID tripId, Instant now);

    boolean existsByIdAndTripId(UUID id, UUID tripId);
}
