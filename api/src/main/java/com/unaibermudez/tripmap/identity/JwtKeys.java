package com.unaibermudez.tripmap.identity;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.jwk.RSAKey;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;

/**
 * El par RSA que firma y valida los tokens de acceso. {@code keyId} es la
 * huella JWK (RFC 7638) de la clave pública y va en la cabecera {@code kid}.
 */
record JwtKeys(RSAPublicKey publicKey, RSAPrivateKey privateKey, String keyId) {

    private static final Logger log = LoggerFactory.getLogger(JwtKeys.class);
    private static final int MIN_BITS = 2048;

    static JwtKeys load(JwtProperties properties, Environment environment) {
        boolean noPrivate = isBlank(properties.privateKey());
        boolean noPublic = isBlank(properties.publicKey());
        if (noPrivate && noPublic) {
            if (environment.matchesProfiles("prod")) {
                throw new IllegalStateException(
                        "En el perfil prod son obligatorias tripmap.jwt.private-key y tripmap.jwt.public-key");
            }
            log.warn("Sin tripmap.jwt.private-key: se genera un par RSA en memoria. Los tokens dejan de valer "
                    + "al reiniciar; solo sirve en desarrollo y tests.");
            return generate();
        }
        if (noPrivate || noPublic) {
            throw new IllegalStateException("tripmap.jwt.private-key y tripmap.jwt.public-key van juntas");
        }
        return of(parsePublic(properties.publicKey()), parsePrivate(properties.privateKey()));
    }

    static JwtKeys generate() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(MIN_BITS);
            KeyPair pair = generator.generateKeyPair();
            return of((RSAPublicKey) pair.getPublic(), (RSAPrivateKey) pair.getPrivate());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static JwtKeys of(RSAPublicKey publicKey, RSAPrivateKey privateKey) {
        if (publicKey.getModulus().bitLength() < MIN_BITS) {
            throw new IllegalStateException("La clave RSA del JWT tiene que ser de " + MIN_BITS + " bits o más");
        }
        // Una pareja cambiada firmaría tokens que la propia API rechaza: mejor no arrancar.
        if (privateKey instanceof RSAPrivateCrtKey crt
                && (!crt.getModulus().equals(publicKey.getModulus())
                        || !crt.getPublicExponent().equals(publicKey.getPublicExponent()))) {
            throw new IllegalStateException("tripmap.jwt.private-key y tripmap.jwt.public-key no son del mismo par");
        }
        try {
            String keyId = new RSAKey.Builder(publicKey).build().computeThumbprint().toString();
            return new JwtKeys(publicKey, privateKey, keyId);
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    private static RSAPublicKey parsePublic(String pem) {
        try {
            return (RSAPublicKey) KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(der(pem)));
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("tripmap.jwt.public-key no es una clave pública RSA en PEM", e);
        }
    }

    private static RSAPrivateKey parsePrivate(String pem) {
        if (pem.contains("RSA PRIVATE KEY")) {
            throw new IllegalStateException(
                    "tripmap.jwt.private-key está en PKCS#1; genera la clave con `openssl genpkey` (PKCS#8)");
        }
        try {
            return (RSAPrivateKey) KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der(pem)));
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("tripmap.jwt.private-key no es una clave privada RSA en PEM", e);
        }
    }

    /**
     * Acepta el PEM con saltos de línea, en una sola línea o con {@code \n}
     * escritos a mano, porque en un {@code .env} lo cómodo es una línea.
     */
    private static byte[] der(String pem) {
        String body = pem.replaceAll("-----(BEGIN|END) [A-Z ]+-----", "")
                .replace("\\n", "")
                .replaceAll("\\s", "");
        return Base64.getDecoder().decode(body);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
