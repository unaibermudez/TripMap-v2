package com.unaibermudez.tripmap.identity;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.Locale;

/** Los cuerpos de registro, login y recuperación de la cuenta. El email se normaliza (sin espacios y en minúsculas) antes de validarse. */
final class Credentials {

    private Credentials() {
    }

    private static String normalize(String email) {
        return email == null ? null : email.strip().toLowerCase(Locale.ROOT);
    }

    /** Sin reglas de composición: solo longitud (NIST SP 800-63B). */
    record RegisterRequest(
            @NotBlank(message = "El correo es obligatorio")
            @Email(message = "El correo no es válido")
            @Size(max = 254, message = "El correo no puede pasar de 254 caracteres")
            String email,
            @NotNull(message = "La contraseña es obligatoria")
            @Size(min = 10, max = 128, message = "La contraseña tiene que tener entre 10 y 128 caracteres")
            String password,
            @NotNull(message = "El nombre de usuario es obligatorio")
            @Pattern(regexp = Usernames.PATTERN, message = Usernames.PATTERN_MESSAGE)
            String username,
            @NotNull(message = "El nombre es obligatorio")
            @Size(max = 50, message = "El nombre no puede pasar de 50 caracteres")
            @VisibleText(message = "El nombre tiene que tener algún carácter visible y ninguno de control")
            String displayName) {

        RegisterRequest {
            email = normalize(email);
            username = Usernames.normalize(username);
            displayName = displayName == null ? null : displayName.strip();
        }
    }

    /** Solo se limita el tamaño: la política de contraseñas se aplica al darse de alta. */
    record LoginRequest(
            @NotBlank(message = "El correo es obligatorio")
            @Size(max = 254, message = "El correo no puede pasar de 254 caracteres")
            String email,
            @NotBlank(message = "La contraseña es obligatoria")
            @Size(max = 128, message = "La contraseña no puede pasar de 128 caracteres")
            String password) {

        LoginRequest {
            email = normalize(email);
        }
    }

    /** El token de un correo: 32 bytes en base64url. Uno mal formado se trata como uno que no existe. */
    record EmailTokenRequest(
            @NotBlank(message = "El token es obligatorio")
            @Size(max = 100, message = "El token no puede pasar de 100 caracteres")
            String token) {
    }

    record PasswordResetRequest(
            @NotBlank(message = "El correo es obligatorio")
            @Email(message = "El correo no es válido")
            @Size(max = 254, message = "El correo no puede pasar de 254 caracteres")
            String email) {

        PasswordResetRequest {
            email = normalize(email);
        }
    }

    /** La contraseña nueva, con las mismas reglas que en el alta. */
    record NewPasswordRequest(
            @NotBlank(message = "El token es obligatorio")
            @Size(max = 100, message = "El token no puede pasar de 100 caracteres")
            String token,
            @NotNull(message = "La contraseña es obligatoria")
            @Size(min = 10, max = 128, message = "La contraseña tiene que tener entre 10 y 128 caracteres")
            String password) {
    }
}
