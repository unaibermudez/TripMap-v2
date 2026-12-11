package com.unaibermudez.tripmap.platform;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties({RateLimitProperties.class, QuotaProperties.class})
class LimitsConfig {
}
