package com.unaibermudez.tripmap.trips;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Al arrancar, encola los tramos sin carretera de los viajes ya guardados: los
 * anteriores a las rutas y los que agotaron sus intentos. Va después del
 * sembrado. Lo ya pedido sale de la caché.
 */
@Component
@Order
class RoadRoutesBackfill implements ApplicationRunner {

    private final TripRepository trips;
    private final RoadRoutes roads;

    RoadRoutesBackfill(TripRepository trips, RoadRoutes roads) {
        this.trips = trips;
        this.roads = roads;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        trips.findAll().forEach(roads::enqueueMissing);
    }
}
