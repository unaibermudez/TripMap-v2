package com.unaibermudez.tripmap.routing;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("tripmap.routing")
record RoutingProperties(String baseUrl, String userAgent, Duration timeout, Duration minInterval, int dailyQuota) {
}
