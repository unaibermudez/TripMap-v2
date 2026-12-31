package com.unaibermudez.tripmap.identity;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

/**
 * Firma los permisos con los que un navegador pide una foto (ADR 0010). La clave se deriva de la privada del
 * JWT, así que no hay otro secreto que configurar. La firma solo dice que el permiso lo dio la API: si
 * sigue valiendo se mira en la base en cada petición.
 */
@Component
public class MediaSignatures {

    private static final String ALGORITHM = "HmacSHA256";

    private final SecretKeySpec key;

    MediaSignatures(JwtKeys keys) {
        this.key = new SecretKeySpec(hmac(new SecretKeySpec("tripmap-media-v1".getBytes(StandardCharsets.US_ASCII),
                ALGORITHM), keys.privateKey().getEncoded()), ALGORITHM);
    }

    /** {@code purpose} separa los usos: la firma de uno no vale para otro. */
    public String sign(String purpose, UUID... ids) {
        StringBuilder message = new StringBuilder(purpose);
        for (UUID id : ids) {
            message.append('|').append(id);
        }
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(hmac(key, message.toString().getBytes(StandardCharsets.UTF_8)));
    }

    public boolean matches(String signature, String purpose, UUID... ids) {
        return MessageDigest.isEqual(signature.getBytes(StandardCharsets.UTF_8),
                sign(purpose, ids).getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] hmac(SecretKeySpec key, byte[] message) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            return mac.doFinal(message);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
