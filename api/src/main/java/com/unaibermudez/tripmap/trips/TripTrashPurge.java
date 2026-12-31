package com.unaibermudez.tripmap.trips;

import java.time.Instant;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Vacía la papelera de lo que ha cumplido su plazo. */
@Component
@ConditionalOnProperty(name = "tripmap.trash.purge", havingValue = "true", matchIfMissing = true)
class TripTrashPurge {

    private final TripTrash trash;

    TripTrashPurge(TripTrash trash) {
        this.trash = trash;
    }

    @Scheduled(initialDelayString = "PT5M", fixedDelayString = "PT6H")
    void scheduled() {
        trash.purge(Instant.now());
    }
}
