package com.unaibermudez.tripmap.trips;

import java.util.UUID;

/**
 * Se publica al mandar un viaje a la papelera y al restaurarlo, dentro de la misma transacción: ningún acceso
 * dado antes sigue valiendo, y cada módulo retira el suyo al oírlo.
 */
public record TripAccessRevoked(UUID tripId) {
}
