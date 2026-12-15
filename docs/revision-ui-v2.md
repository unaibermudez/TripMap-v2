# Revisión de la UI de la v2

Hecha el 2026-12-14 en local (API con `spring-boot:test-run` y la web
compilada), en Chrome a 1440 × 900 y a 390 × 844 (móvil). Se recorrió el
flujo completo: portada, registro, «Mis viajes», crear un viaje, el editor
(capítulo, dos paradas, guardar), la vista del dueño y el visor de Islandia.

Rama `ux/revision-v2`. Lo arreglado va primero; lo demás queda para el
diseño de la v2 (paso 6.3 de `tripmap/NEXT_STEPS` del brain).

## Arreglado en la rama

1. **Mensajes de Zod sin traducir a algo útil.** En un viaje vacío, el
   editor enseñaba «Demasiado pequeño: se esperaba que arreglo tuviera >=1
   elementos» en el capítulo y «>=2 elementos» en las coordenadas. Ahora:
   «Añade al menos un capítulo», «Añade al menos una parada a este
   capítulo» y «Coloca la parada: búscala o haz clic en el mapa»
   (`editorMessage` en `lib/editor.ts`, con test).
2. **El mapa del editor no se acercaba a la parada.** Un viaje vacío abre
   el mapa en todo el mundo; al escribir las coordenadas o elegir un
   resultado de la búsqueda, la parada caía dentro de la vista y el mapa no
   se movía, así que no se veía dónde había quedado. Ahora también se acerca
   si el zoom es menor que el de selección (`EditorMap.tsx`).
3. **Crear un viaje dejaba en la lista.** Lo siguiente es siempre el
   editor, así que «Crear viaje» lleva a `/mis-viajes/:id/editar`.
4. **El viaje sin paradas en el visor tenía la jerarquía al revés.** La
   acción («Añadir paradas en el editor») era un enlace de texto y la salida
   («Volver a la portada») el botón; además llevaba a la portada en vez de a
   «Mis viajes». Ahora la acción es el botón y la salida un enlace a «Mis
   viajes», también en «Viaje no encontrado» (`MessagePage` admite `action`
   y `back`).

Comprobado: `npm run typecheck`, 597 tests de Vitest y 72 e2e de
Playwright en verde, y cada arreglo visto en el navegador.

## Pendiente, para decidir en el diseño

Por orden de lo que más se nota:

1. ~~**El visor de la v2 no tiene el pulido de la v1.** El PR #6 de `TripMap`
   (portada con «Empezar el viaje», «Siguiente» en el color del capítulo,
   progreso, entrada y cierre de capítulo, tooltips en el mapa, miniatura en
   la hoja de móvil, pistas) se fusionó el 2026-12-13, después de portar el
   visor. A 1440 px la v2 aún corta «Glaciares …» y «Oeste y Sn…» en el
   raíl, que la v1 ya arregló. El parche no entra limpio (la v2 tiene fechas
   relativas y datos de la API), así que es un port a mano de unas 1.300
   líneas: un slice propio.~~ Hecho en la rama `ux/pulido-visor`
   (2026-12-14), con una fusión a tres bandas por fichero y la adaptación a
   los días relativos. El resumen de la portada es la descripción del viaje:
   la semilla de Islandia la trae, pero el viaje ya creado en producción no
   la tiene y hay que escribirla en el editor.
2. **No hay botón principal.** Todos los botones usan el mismo
   `buttonClass` (marco fino y texto en mayúsculas): «Crear cuenta», «Crear
   viaje», «Cancelar» y «Guardar» pesan lo mismo. Hace falta una variante
   primaria en el sistema de diseño.
3. ~~**Errores antes de escribir.** Al añadir un capítulo o una parada salen
   en rojo «no puede estar vacío» y «debe ser un código ISO2» en todos los
   campos a la vez. Lo normal es enseñarlos al salir del campo o al
   intentar guardar.~~ Hecho en la rama `fix/editor-pulido` (2026-12-14):
   un capítulo o una parada nuevos solo enseñan el error de los campos
   tocados (al escribir o al salir de ellos) y, tras intentar guardar, todos.
4. ~~**La vista del dueño es un callejón.** En `/mis-viajes/:id/ver` no hay
   cabecera ni enlace para volver al editor o a «Mis viajes»; solo el botón
   atrás del navegador.~~ Hecho en `fix/editor-pulido`: «Editar» en la placa
   del título.
5. **Dos botones de guardar en el editor.** «Guardar datos del viaje» (los
   metadatos, PATCH) y «Guardar» arriba (el itinerario, PUT). Para quien lo
   usa es un único viaje; o se unifican o se explica la diferencia.
6. ~~**País a mano.**~~ No era un fallo: al elegir un resultado de la
   búsqueda el país ya se rellena solo, y una parada nueva hereda el de la
   anterior. Aquí no se vio porque Nominatim no respondía.
7. **El editor en móvil.** La cabecera ocupa tres líneas y el formulario y
   el mapa se reparten la pantalla a medias; editar en el móvil es incómodo.
   Puede bastar con decidir que el editor es de escritorio y decirlo.
8. **Detalles.**
   - La portada es solo el título y un botón «Islandia 2026», con «TripMap»
     repetido en la cabecera. Es el sitio del catálogo de M3.
   - ~~«Mover a» del selector de capítulo y la etiqueta de longitud se
     parten en dos líneas en la columna del editor.~~ Hecho en
     `fix/editor-pulido`.
   - ~~El aviso «El buscador no responde» sigue en rojo después de colocar la
     parada a mano.~~ Hecho en `fix/editor-pulido`.
   - ~~Barra de scroll clara del sistema en la columna del editor, sobre fondo
     oscuro.~~ Hecho en `fix/editor-pulido`, con `color-scheme: dark` para
     todos los controles nativos.
   - En el visor, el nombre de la parada se pisa con el rótulo del mapa base
     («Gijón» dos veces). Pasa igual en la v1.
   - ~~Cada página sin sesión deja un 401 en la consola (la comprobación de
     `/auth/refresh`). Es esperado, pero ensucia la consola.~~ Hecho en
     `fix/descripcion-y-401`: sin cookie, el refresh responde 204.

## Lo que no se pudo probar

- **La búsqueda de lugares:** Nominatim no respondía desde este equipo
  (`ResourceAccessException` en el log). La app lo dice bien («El buscador
  no responde; coloca la parada con un clic en el mapa»); la búsqueda en sí
  queda por ver en producción.
- Fotos y acceso con Google: fuera de lo que hay hoy en local.
