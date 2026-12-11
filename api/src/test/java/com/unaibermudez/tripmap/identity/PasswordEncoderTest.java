package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

class PasswordEncoderTest {

    private final PasswordEncoder encoder = new SecurityConfig().passwordEncoder();

    @Test
    void hashesWithArgon2idAndVerifies() {
        String password = "una contraseña larga";

        String hash = encoder.encode(password);

        assertThat(hash).startsWith("$argon2id$v=19$m=19456,t=2,p=1$").doesNotContain(password);
        assertThat(encoder.matches(password, hash)).isTrue();
        assertThat(encoder.matches("otra contraseña", hash)).isFalse();
    }

    @Test
    void saltsEveryHash() {
        assertThat(encoder.encode("la misma contraseña")).isNotEqualTo(encoder.encode("la misma contraseña"));
    }
}
