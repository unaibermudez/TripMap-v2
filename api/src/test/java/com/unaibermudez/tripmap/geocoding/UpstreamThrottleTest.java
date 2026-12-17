package com.unaibermudez.tripmap.geocoding;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.unaibermudez.tripmap.geocoding.nominatim.UpstreamThrottle;
import java.time.Duration;
import org.junit.jupiter.api.Test;

class UpstreamThrottleTest {

    private static UpstreamThrottle throttle(Duration interval, Duration maxWait) {
        return new UpstreamThrottle(new GeocodingProperties("http://unused", "ua", Duration.ofSeconds(1), interval,
                maxWait, Duration.ofDays(90)));
    }

    @Test
    void spacesRequestsByTheMinimumInterval() {
        UpstreamThrottle throttle = throttle(Duration.ofMillis(200), Duration.ofSeconds(5));
        long start = System.nanoTime();
        throttle.acquire();
        throttle.acquire();
        throttle.acquire();
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isGreaterThanOrEqualTo(Duration.ofMillis(390));
    }

    @Test
    void failsInsteadOfWaitingMoreThanTheMaximum() {
        UpstreamThrottle throttle = throttle(Duration.ofSeconds(10), Duration.ofMillis(100));
        throttle.acquire();
        assertThatThrownBy(throttle::acquire).isInstanceOf(GeocodingUnavailableException.class);
    }

    @Test
    void patientCallersWaitTheirTurnInsteadOfFailing() {
        UpstreamThrottle throttle = throttle(Duration.ofMillis(200), Duration.ofMillis(10));
        long start = System.nanoTime();
        throttle.acquire(Duration.ofSeconds(5));
        throttle.acquire(Duration.ofSeconds(5));
        throttle.acquire(Duration.ofSeconds(5));
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isGreaterThanOrEqualTo(Duration.ofMillis(390));
        assertThatThrownBy(() -> throttle.acquire(Duration.ofMillis(10)))
                .isInstanceOf(GeocodingUnavailableException.class);
    }
}
