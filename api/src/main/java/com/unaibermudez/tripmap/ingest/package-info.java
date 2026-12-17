/**
 * De fotos a paradas: agrupa las fotos de un viaje por lugar y por tiempo para
 * proponer paradas. Lee la tabla {@code photo} (posición y hora privadas) y no
 * expone nada por HTTP; la API de propuestas llega en el slice 6.4.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Importación")
package com.unaibermudez.tripmap.ingest;
