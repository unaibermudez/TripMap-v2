package com.unaibermudez.tripmap.geocoding.nominatim;

import com.unaibermudez.tripmap.geocoding.GeocodingProperties;
import com.unaibermudez.tripmap.geocoding.GeocodingUnavailableException;
import org.springframework.stereotype.Component;

/**
 * Turnos hacia Nominatim: una petición cada {@code min-interval} para toda la
 * app (su política de uso). Cada llamante reserva el siguiente hueco y espera
 * hasta él; si el hueco cae más allá de {@code max-wait} no se reserva y se
 * contesta 503, para no acumular hilos bloqueados. Vale con una instancia.
 */
@Component
public class UpstreamThrottle {

    private final long intervalNanos;
    private final long maxWaitNanos;
    private long nextFree = System.nanoTime();

    public UpstreamThrottle(GeocodingProperties properties) {
        this.intervalNanos = properties.minInterval().toNanos();
        this.maxWaitNanos = properties.maxWait().toNanos();
    }

    /** Bloquea hasta que toca la petición; lanza {@link GeocodingUnavailableException} si habría que esperar demasiado. */
    public void acquire() {
        long wait;
        synchronized (this) {
            long now = System.nanoTime();
            long slot = Math.max(now, nextFree);
            wait = slot - now;
            if (wait > maxWaitNanos) {
                throw new GeocodingUnavailableException();
            }
            nextFree = slot + intervalNanos;
        }
        if (wait > 0) {
            try {
                Thread.sleep(wait / 1_000_000, (int) (wait % 1_000_000));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new GeocodingUnavailableException();
            }
        }
    }
}
