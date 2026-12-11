package com.unaibermudez.tripmap.platform;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Activa los {@code @Scheduled} de todos los módulos (limpiezas periódicas). */
@Configuration
@EnableScheduling
class SchedulingConfig {
}
