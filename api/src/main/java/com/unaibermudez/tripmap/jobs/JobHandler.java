package com.unaibermudez.tripmap.jobs;

/**
 * Hace los trabajos de un tipo. Puede ejecutarse más de una vez para el mismo
 * trabajo (un reinicio a medias), así que tiene que ser idempotente.
 */
public interface JobHandler {

    /** El tipo de los trabajos que atiende, único en toda la aplicación. */
    String type();

    /** Lanzar cualquier excepción reintenta el trabajo más tarde. */
    void handle(String payload) throws Exception;
}
