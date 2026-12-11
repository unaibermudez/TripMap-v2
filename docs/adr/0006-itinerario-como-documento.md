# 0006. El itinerario se edita como documento

Fecha: 2026-12-11. Estado: aceptada.

## Contexto

Las reglas del itinerario dependen del orden de todo el viaje: la primera
parada no tiene llegada, el resto sí, los slugs son únicos en el viaje y las
posiciones son correlativas. Con un CRUD por parada, insertar una parada toca
de tres a cinco filas en varias peticiones y deja estados intermedios
inválidos. La v1 validaba el viaje entero de una vez (`src/lib/loader.ts`).

## Decisión

- `GET /api/v1/trips/{id}/itinerary` devuelve el documento completo
  (capítulos con sus paradas anidadas) y `PUT` lo sustituye entero. Los
  metadatos del viaje siguen en `PATCH /trips/{id}`.
- Bloqueo optimista sobre `trip.version` (`@Version`): el `ETag` es
  `"<version>"`, el `PUT` exige `If-Match` (428 si falta, 412 si no
  coincide) y sube la versión aunque solo cambien paradas. Lo primero que
  escribe el `PUT` es el viaje, con la versión en el `WHERE`: si dos `PUT`
  llegan con la misma versión, el segundo espera el bloqueo de la fila, no
  encuentra su versión y da 412 sin haber tocado nada más.
- El documento se valida entero con `ItineraryValidator` (422 con un JSON
  Pointer por regla) antes de escribir.
- Se aplica por ids estables, no borrando y volviendo a crear:
  - Las paradas llevan un UUID creado en el cliente. Las que ya existen se
    actualizan en su fila, las nuevas se insertan y las que faltan se borran.
    Un id de parada de otro viaje es un 422 (`stop-id-taken`).
  - Los capítulos nuevos van sin id y el servidor se lo asigna; uno con id
    tiene que ser de este viaje (`chapter-not-found`). Así un cliente no
    necesita generar ids para algo que no enlaza desde fuera, y el contrato
    de entrada (`ItineraryInput`) solo difiere del de salida en ese campo.
  - Las filas se escriben con SQL y no con las colecciones de JPA: con
    `orphanRemoval`, mover una parada de capítulo la borraría. Los UNIQUE de
    posición y de slug son diferibles, así que reordenar o intercambiar
    slugs en la misma transacción no choca.
- El tramo de llegada se guarda en `route_segment` con el `input_hash` de lo
  que lo produce (extremos, modo y puntos de paso). Al guardar, el tramo cuyo
  hash ya no coincide se borra; los demás se conservan. Hasta que M7 los
  recalcule, el cliente dibuja el spline.
- El cuerpo del `PUT` está limitado a 2 MB (413).

## Consecuencias

- El servidor valida todo de una vez y nunca guarda un itinerario a medias.
- Dos pestañas que editan el mismo viaje no se pisan: la segunda recibe 412 y
  tiene que recargar.
- Mantener el id de la parada conserva su ruta calculada y sus fotos (M5) al
  reordenar o cambiar textos.
- Cada guardado envía el documento entero; con el límite de 500 paradas y el
  tamaño real de un viaje (Islandia ocupa unos 28 KB) no es un problema.
