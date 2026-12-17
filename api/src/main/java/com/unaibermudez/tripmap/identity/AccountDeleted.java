package com.unaibermudez.tripmap.identity;

import java.util.UUID;

/**
 * Se publica cuando una cuenta ya se ha borrado (tras confirmar la transacción). Los datos que cuelgan
 * de ella en la base caen por las FK en cascada; este evento es para lo que vive fuera, como los
 * ficheros de las fotos.
 */
public record AccountDeleted(UUID userId) {
}
