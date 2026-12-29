package com.unaibermudez.tripmap;

import java.util.UUID;

/** El cuerpo de {@code POST /auth/register} para los tests a los que les da igual el username. */
public final class RegisterBody {

    private RegisterBody() {
    }

    public static String of(String email, String password) {
        return of(email, password, randomUsername());
    }

    public static String of(String email, String password, String username) {
        return "{\"email\":\"" + email + "\",\"password\":\"" + password + "\",\"username\":\"" + username
                + "\",\"displayName\":\"Ana\"}";
    }

    public static String randomUsername() {
        return "u-" + UUID.randomUUID().toString().replace("-", "").substring(0, 18);
    }
}
