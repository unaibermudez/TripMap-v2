package com.unaibermudez.tripmap.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class JwtKeysTest {

    @Test
    void generatesAKeyPairWhenNoneIsConfigured() {
        JwtKeys keys = JwtKeys.load(properties(null, null), new MockEnvironment());

        assertThat(keys.publicKey().getModulus().bitLength()).isGreaterThanOrEqualTo(2048);
        assertThat(keys.keyId()).isNotBlank();
    }

    @Test
    void refusesToStartInProdWithoutKeys() {
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");

        assertThatThrownBy(() -> JwtKeys.load(properties("", ""), prod))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("prod");
    }

    @Test
    void loadsPemKeysInSeveralLinesOrInOne() {
        JwtKeys source = JwtKeys.generate();
        String privatePem = pem("PRIVATE KEY", source.privateKey().getEncoded());
        String publicPem = pem("PUBLIC KEY", source.publicKey().getEncoded());
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");

        JwtKeys multiline = JwtKeys.load(properties(privatePem, publicPem), prod);
        JwtKeys oneLine = JwtKeys.load(properties(privatePem.replace("\n", ""), publicPem.replace("\n", "\\n")), prod);

        assertThat(multiline.publicKey()).isEqualTo(source.publicKey());
        assertThat(multiline.keyId()).isEqualTo(source.keyId());
        assertThat(oneLine.privateKey()).isEqualTo(source.privateKey());
    }

    @Test
    void rejectsKeysFromDifferentPairs() {
        String privatePem = pem("PRIVATE KEY", JwtKeys.generate().privateKey().getEncoded());
        String publicPem = pem("PUBLIC KEY", JwtKeys.generate().publicKey().getEncoded());

        assertThatThrownBy(() -> JwtKeys.load(properties(privatePem, publicPem), new MockEnvironment()))
                .hasMessageContaining("mismo par");
    }

    @Test
    void rejectsHalfAConfiguration() {
        String publicPem = pem("PUBLIC KEY", JwtKeys.generate().publicKey().getEncoded());

        assertThatThrownBy(() -> JwtKeys.load(properties(null, publicPem), new MockEnvironment()))
                .hasMessageContaining("van juntas");
    }

    private static JwtProperties properties(String privateKey, String publicKey) {
        return new JwtProperties("tripmap", Duration.ofMinutes(15), privateKey, publicKey);
    }

    private static String pem(String type, byte[] der) {
        String body = Base64.getMimeEncoder(64, "\n".getBytes()).encodeToString(der);
        return "-----BEGIN " + type + "-----\n" + body + "\n-----END " + type + "-----\n";
    }
}
