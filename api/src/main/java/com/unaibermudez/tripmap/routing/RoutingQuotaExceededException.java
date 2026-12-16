package com.unaibermudez.tripmap.routing;

/** El usuario ha gastado sus rutas de hoy. No sirve reintentarlo antes de mañana. */
public class RoutingQuotaExceededException extends RuntimeException {

    RoutingQuotaExceededException() {
        super("Cuota diaria de rutas agotada");
    }
}
