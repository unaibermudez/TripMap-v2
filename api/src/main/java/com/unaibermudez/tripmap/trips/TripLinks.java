package com.unaibermudez.tripmap.trips;

import java.util.UUID;

/** Lo que este módulo pregunta de los enlaces compartidos. Lo contesta {@code sharing}, que depende de él. */
public interface TripLinks {

    /** Si el viaje tiene algún enlace que ni está revocado ni ha caducado. */
    boolean anyActive(UUID tripId);
}
