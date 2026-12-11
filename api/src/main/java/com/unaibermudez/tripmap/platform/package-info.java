/**
 * Infraestructura común al resto de módulos: configuración, errores y lo que
 * no pertenece a ninguna funcionalidad concreta. Es un módulo abierto porque
 * todos los demás dependen de él.
 */
@ApplicationModule(type = ApplicationModule.Type.OPEN)
package com.unaibermudez.tripmap.platform;

import org.springframework.modulith.ApplicationModule;
