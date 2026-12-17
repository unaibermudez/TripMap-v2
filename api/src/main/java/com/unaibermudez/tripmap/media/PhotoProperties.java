package com.unaibermudez.tripmap.media;

import java.nio.file.Path;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("tripmap.photos")
record PhotoProperties(String bucket, Path dir) {
}
