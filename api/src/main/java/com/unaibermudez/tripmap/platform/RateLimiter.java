package com.unaibermudez.tripmap.platform;

import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.EstimationProbe;
import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Límite de peticiones con Bucket4j, en memoria: solo vale con una instancia
 * de la API (la de producción, ADR de despliegue). Con varias habría que
 * pasar los buckets a un almacén compartido. Un cubo inactivo durante un
 * periodo completo ya está lleno otra vez, así que descartarlo no cambia el
 * resultado y mantiene el mapa acotado.
 */
@Component
public class RateLimiter {

    private record Entry(Bucket bucket, Duration period, long[] lastUsedNanos) {
    }

    private final ConcurrentHashMap<String, Entry> buckets = new ConcurrentHashMap<>();
    private final RateLimitProperties properties;

    RateLimiter(RateLimitProperties properties) {
        this.properties = properties;
    }

    /** Cuenta una petición contra {@code name:key} y lanza {@link RateLimitedException} si se pasa. */
    public void check(String name, String key, RateLimitProperties.Rule rule) {
        if (!properties.enabled()) {
            return;
        }
        ConsumptionProbe probe = entry(name, key, rule).bucket().tryConsumeAndReturnRemaining(1);
        if (!probe.isConsumed()) {
            throw rateLimited(probe.getNanosToWaitForRefill());
        }
    }

    /** Lanza {@link RateLimitedException} si {@code name:key} no tiene cupo, sin gastar ninguno. */
    public void require(String name, String key, RateLimitProperties.Rule rule) {
        if (!properties.enabled()) {
            return;
        }
        EstimationProbe probe = entry(name, key, rule).bucket().estimateAbilityToConsume(1);
        if (!probe.canBeConsumed()) {
            throw rateLimited(probe.getNanosToWaitForRefill());
        }
    }

    /** Gasta un cupo de {@code name:key} (por ejemplo, tras un intento fallido) sin lanzar nada. */
    public void spend(String name, String key, RateLimitProperties.Rule rule) {
        if (!properties.enabled()) {
            return;
        }
        entry(name, key, rule).bucket().tryConsume(1);
    }

    private Entry entry(String name, String key, RateLimitProperties.Rule rule) {
        Entry entry = buckets.computeIfAbsent(name + ":" + key, k -> new Entry(
                Bucket.builder().addLimit(Bandwidth.builder().capacity(rule.capacity())
                        .refillGreedy(rule.capacity(), rule.period()).build()).build(),
                rule.period(), new long[1]));
        entry.lastUsedNanos()[0] = System.nanoTime();
        return entry;
    }

    private static RateLimitedException rateLimited(long nanosToWait) {
        long seconds = Math.max(1, TimeUnit.NANOSECONDS.toSeconds(nanosToWait + 999_999_999));
        return new RateLimitedException(seconds);
    }

    @Scheduled(fixedDelay = 60_000)
    void evictIdle() {
        long now = System.nanoTime();
        buckets.values().removeIf(entry -> now - entry.lastUsedNanos()[0] > entry.period().toNanos());
    }

    int size() {
        return buckets.size();
    }
}
