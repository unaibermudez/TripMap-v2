# 0008. Cola de trabajos en Postgres, sin broker

Fecha: 2026-12-16. Estado: aceptada.

## Contexto

Hay trabajo que no cabe en una petición HTTP: las rutas de carretera con OSRM,
que pide no pasar de una petición por segundo, y después los correos, el
borrado de cuentas y el procesado de fotos. La v2 corre en una sola instancia
con PostgreSQL, y no tiene más piezas que operar.

## Decisión

- Una tabla `job` en Postgres (slice 4.1). `JobQueue.enqueue` inserta dentro de
  la transacción en curso: si el cambio que origina el trabajo se deshace, el
  trabajo tampoco existe.
- Cada tipo de trabajo tiene un `JobHandler`. El módulo `jobs` no conoce a
  ninguno; hoy el único es `trips.route`, el de los tramos en coche o autobús.
- Un sondeo cada dos segundos vacía la cola en lotes de 20. Cada trabajo se
  reclama con un `UPDATE` sobre la fila que elige un `SELECT ... FOR UPDATE
  SKIP LOCKED`, así que dos procesos no cogen el mismo.
- Si sale bien, la fila se borra. Si falla, vuelve a `PENDING` tras una espera
  que se duplica (30 s, 1, 2 y 4 min); al quinto intento pasa a `DEAD`, con el
  último error guardado.
- Un trabajo `RUNNING` desde hace más de cinco minutos es de un proceso que
  murió a medias, y se vuelve a coger.
- Hay dos variantes de encolado: `enqueueIfAbsent`, que no añade otro igual si
  ya hay uno pendiente, y `enqueueAt`, que no lo deja correr antes de una fecha.

## Consecuencias

- Un trabajo puede correr más de una vez si el proceso cae después de su efecto
  y antes de borrar la fila. Los handlers tienen que ser idempotentes.
- La cola comparte la base de datos con la API. Con el volumen de una persona
  no se nota; si algún día se nota, es lo primero que mirar.
- Un trabajo `DEAD` no avisa a nadie: queda en la tabla y en el log.

## Desviaciones respecto al plan

- `docs/PLAN.md` §2 pone en la cola los correos, el borrado de cuentas y el
  procesado de fotos. Hoy solo va `trips.route`: el borrado de cuenta es
  síncrono (4.3) y las fotos se procesan en la propia petición (5.2 y 5.3). El
  correo llega en 4.2.
- El plan dice que OSRM y Nominatim pasan siempre por la cola. OSRM sí, por
  `trips.route`. Nominatim no: `/geocode` (2.4a) llama en la petición y limita a
  un turno por segundo en memoria del proceso, con 503 si la espera pasa de dos
  segundos.
