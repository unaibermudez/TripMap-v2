package com.unaibermudez.tripmap.identity;

import java.util.UUID;

/**
 * Un módulo que guarda datos de una persona y los aporta a su exportación (RGPD). {@code identity} no
 * conoce a los demás módulos: cada uno se anuncia con este contrato y se añade como una sección más.
 */
public interface AccountDataContributor {

    /** El nombre de la sección en el JSON de la exportación. */
    String section();

    /** Todo lo que el módulo guarda de esa persona, en una forma que Jackson sepa escribir. */
    Object export(UUID userId);
}
