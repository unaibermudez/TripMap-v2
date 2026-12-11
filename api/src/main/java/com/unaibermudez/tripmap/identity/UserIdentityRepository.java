package com.unaibermudez.tripmap.identity;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

interface UserIdentityRepository extends JpaRepository<UserIdentity, UUID> {

    boolean existsByUserIdAndProvider(UUID userId, UserIdentity.Provider provider);

    Optional<UserIdentity> findByProviderAndSubject(UserIdentity.Provider provider, String subject);
}
