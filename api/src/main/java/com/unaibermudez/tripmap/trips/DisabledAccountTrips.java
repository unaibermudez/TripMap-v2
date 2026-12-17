package com.unaibermudez.tripmap.trips;

import com.unaibermudez.tripmap.identity.AccountDisabled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** Una cuenta desactivada no deja nada publicado: sus viajes pasan a privados y salen del catálogo. */
@Component
class DisabledAccountTrips {

    private final TripRepository trips;

    DisabledAccountTrips(TripRepository trips) {
        this.trips = trips;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void onAccountDisabled(AccountDisabled event) {
        trips.unpublishAllOf(event.userId());
    }
}
