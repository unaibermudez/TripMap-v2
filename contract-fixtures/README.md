# Fixtures del contrato del itinerario

Casos JSON del itinerario que pasan en los dos lados: JUnit en `api/`
(`ItineraryContractFixturesTest`) y Vitest en `web/`
(`src/lib/contractFixtures.test.ts`). El servidor es la autoridad; el cliente
solo comprueba las reglas que también tiene.

## Estructura

```
contract-fixtures/itinerary/
  valid/<caso>.json
  invalid/<caso>.json
```

Un fichero por caso, con el nombre de lo que prueba. Los ficheros se generan a
mano o con un script, pero el contenido es el que manda: se recorren todos los
`.json` de las dos carpetas, no hay un índice.

## Formato

Un caso válido:

```json
{
  "description": "Qué prueba",
  "serverOnly": true,
  "document": { "chapters": [ ... ] }
}
```

Un caso inválido añade las violaciones que el servidor tiene que devolver:

```json
{
  "description": "dayStart posterior a dayEnd.",
  "expected": [
    { "pointer": "/chapters/0/stops/1/dayEnd", "code": "day-end-before-day-start" }
  ],
  "document": { "chapters": [ ... ] }
}
```

- `document` es un `ItineraryDocument`: capítulos con paradas anidadas, sin
  título ni fecha de inicio del viaje (el test del cliente añade un título).
  Lo ausente se omite; no se usa `null`, porque el cliente no lo acepta.
- `expected` es la lista **completa** de violaciones, en cualquier orden:
  JUnit exige exactamente esas, ni más ni menos. `pointer` es un JSON Pointer
  (RFC 6901) al campo dentro del documento y `code` el identificador estable
  en kebab-case.
- `serverOnly: true` marca una regla que el cliente no comprueba (UUID, slugs,
  límites de tamaño, ids de capítulo ausentes). Vitest la salta.
- `parseError: true` (solo en inválidos) marca un documento que el servidor
  rechaza al leer el JSON, antes de validar (un id que no es UUID o un
  `arrivalMode` fuera del enum). JUnit espera una excepción de Jackson y
  `expected` va vacío; el cliente lo rechaza igualmente salvo que además sea
  `serverOnly`.

## Qué comprueba cada lado

- JUnit: los válidos no producen violaciones; en los inválidos, la lista de
  `{pointer, code}` coincide exactamente con `expected`.
- Vitest: `loadTrip` acepta los válidos y rechaza los inválidos. Cuando el
  error es de esquema (Zod), el primer `pointer` esperado tiene que estar entre
  las rutas del error. Las reglas de coherencia del loader (ids repetidos,
  llegadas) solo nombran entidades, así que ahí basta con el rechazo.

## Añadir un caso

Un fichero nuevo en la carpeta que toque. Si es una regla nueva del servidor,
se añade antes en `ItineraryValidator` con su `code`; si el cliente también la
tiene, el caso no lleva `serverOnly`.
