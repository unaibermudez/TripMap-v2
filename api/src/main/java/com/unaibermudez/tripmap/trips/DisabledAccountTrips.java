package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.AccountDisabled;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** Una cuenta desactivada no deja nada publicado: sus viajes pasan a privados y salen del catálogo. */
@Component
class DisabledAccountTrips {

    private final TripRepository trips;
    private final JdbcTemplate jdbc;

    DisabledAccountTrips(TripRepository trips, JdbcTemplate jdbc) {
        this.trips = trips;
        this.jdbc = jdbc;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void onAccountDisabled(AccountDisabled event) {
        // La cuenta antes que los viajes, para esperar a un guardado de destacados (ver ProfileHighlights) en vez de
        // interbloquearse con él. FOR UPDATE y no menos: es lo que choca con su FOR KEY SHARE.
        jdbc.queryForList("SELECT id FROM app_user WHERE id = ? FOR UPDATE", event.userId());
        trips.unpublishAllOf(event.userId());
    }
}
