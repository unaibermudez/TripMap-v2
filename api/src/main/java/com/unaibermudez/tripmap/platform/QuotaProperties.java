package com.unaibermudez.tripmap.platform;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.unit.DataSize;

/** Límites por cuenta. Los administradores no los tienen. */
@ConfigurationProperties("tripmap.quota")
public record QuotaProperties(long maxTrips, long maxPhotos, DataSize maxBytes) {
}
