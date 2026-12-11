# 0002. Fechas relativas

Fecha: 2026-12-11. Estado: aceptada.

## Contexto

En la v1 cada parada y cada capítulo llevan fechas de calendario
(`dateStart`, `dateEnd`), porque solo había un viaje y ya estaba hecho. La v2
añade los itinerarios plantilla: viajes que el autor escribe sin haberlos
hecho y que otras personas duplican para hacerlos en sus propias fechas. Una
plantilla no tiene fechas de calendario, pero sí un orden por días.

## Decisión

- `trip.start_date` es opcional: la tienen los viajes hechos y las copias de
  una plantilla; las plantillas, no.
- Cada parada guarda días relativos al inicio del viaje: `day_start`
  (obligatorio, desde 1) y `day_end` (opcional, nunca menor que `day_start`).
- La fecha real se calcula: `start_date + día - 1`. Sin `start_date`, la
  interfaz muestra «Día 3».
- Los capítulos no guardan fechas: se derivan de la primera y la última
  parada de cada uno.

## Consecuencias

- Un solo modelo para viajes hechos y plantillas; `kind` no cambia cómo se
  guardan las fechas.
- Duplicar una plantilla es copiar el viaje y elegir `start_date`, sin tocar
  ninguna parada.
- Mover la fecha de inicio de un viaje es cambiar un campo.
- Las fechas de la v1 se convierten a días al migrar Islandia (slice 0.3),
  con el primer día del viaje como `start_date`.
- La base de datos solo comprueba `day_start >= 1` y `day_end >= day_start`;
  que los días no retrocedan entre paradas seguidas es una regla del
  validador del itinerario (slice 1.7).
