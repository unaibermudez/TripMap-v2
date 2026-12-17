package com.unaibermudez.tripmap.identity;

import java.util.UUID;

/**
 * Se publica cuando un administrador desactiva una cuenta (tras confirmar la transacción). Lo que esa
 * persona tenía publicado deja de verse: cada módulo lo hace por su cuenta al oírlo.
 */
public record AccountDisabled(UUID userId) {
}
