package com.unaibermudez.tripmap.jobs;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Vacía la cola cada pocos segundos. Los tests lo apagan y llaman al worker ellos. */
@Component
@ConditionalOnProperty(name = "tripmap.jobs.poll", havingValue = "true", matchIfMissing = true)
class JobPoller {

    /** Tope por pasada, para no acaparar el hilo de las tareas programadas. */
    private static final int BATCH = 20;

    private final JobWorker worker;

    JobPoller(JobWorker worker) {
        this.worker = worker;
    }

    @Scheduled(fixedDelayString = "PT2S")
    void poll() {
        for (int i = 0; i < BATCH && worker.runNext(); i++) {
            // Cada vuelta hace un trabajo.
        }
    }
}
