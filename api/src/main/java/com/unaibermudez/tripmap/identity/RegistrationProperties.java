package com.unaibermudez.tripmap.identity;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Si se pueden crear cuentas nuevas. Cierra el alta con contraseña y, desde el
 * slice 1.3, también el alta con Google; entrar con una cuenta que ya existe
 * sigue funcionando.
 */
@ConfigurationProperties("tripmap.registration")
record RegistrationProperties(boolean enabled) {
}
