package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.unaibermudez.tripmap.TestcontainersConfiguration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

@SpringBootTest
@Import(TestcontainersConfiguration.class)
class AuthorSeedTest {

    private static final UUID AUTHOR_ID = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired
    private AppUserRepository users;

    @Test
    void authorIsSeededAsAdminWithoutPassword() {
        assertThat(users.findById(AUTHOR_ID)).hasValueSatisfying(author -> {
            assertThat(author.getEmail()).isEqualTo("autor@tripmap.local");
            assertThat(author.getRole()).isEqualTo(AppUser.Role.ADMIN);
            assertThat(author.getPasswordHash()).isNull();
            assertThat(author.getUsername()).isEqualTo("tripmap");
            assertThat(author.getDisplayName()).isEqualTo("TripMap");
            assertThat(author.getEmailVerifiedAt()).isNotNull();
        });
    }
}
