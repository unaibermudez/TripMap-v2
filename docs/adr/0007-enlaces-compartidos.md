# 0007. Enlaces compartidos

Fecha: 2026-12-15. Estado: aceptada.

## Contexto

Un viaje `LINK` ("por enlace") tiene que verse sin cuenta para quien tenga una
dirección, y dejar de verse en cuanto el dueño la revoca. La dirección es lo
único que protege el viaje: quien la tenga lo ve.

## Decisión

- El token son 256 bits de `SecureRandom` en base64url (43 caracteres) y en
  `share_link` solo se guarda su SHA-256 (`token_hash`, único). Una fuga de la
  base de datos o de los logs de la base no da direcciones que abran viajes.
  Es el mismo esquema que el refresh (ADR 0004).
- Por eso **la dirección completa se enseña una sola vez**, al crear el
  enlace. Si se pierde, se revoca y se crea otro. La lista de enlaces enseña
  solo estado y fechas.
- Un viaje puede tener varios enlaces, cada uno con su caducidad (7 días, 30
  días o nunca) y su revocación. Un tope de 20 activos por viaje (409) evita
  que la lista crezca sin fin; no es una medida de seguridad.
- **Revocar corta en la petición siguiente.** `GET /public/shared/{token}`
  busca el enlace en cada petición, sin caché en el servidor, y las
  respuestas llevan `Cache-Control: private, no-cache` (el `ETag` de la
  geometría sigue valiendo, pero el enlace se comprueba antes de contestar
  304). Una caché compartida en medio las serviría tras revocar.
- Un enlace que no existe, está revocado o caducado, o cuyo viaje es privado,
  da el mismo 404: no se distingue entre "no existe" y "ya no vale".
- Un viaje privado no se abre ni con un enlace válido; los enlaces siguen
  guardados y vuelven a abrir si el viaje pasa a `LINK` o `PUBLIC`.
- Una dirección `/s/{token}` lleva el secreto en la ruta, así que se sirve
  con `Referrer-Policy: no-referrer` y `noindex` para que no salga hacia
  otros sitios ni a los buscadores.
- El módulo `sharing` no conoce las entidades de `trips`: gestiona la
  tabla `share_link` (la FK al viaje, con `ON DELETE CASCADE`, es solo de base
  de datos) y habla con `trips` por `SharedTrips`, una clase del paquete raíz
  que delega en `TripAccessPolicy`.

## Consecuencias

- Compartir por enlace es secreto por oscuridad con 256 bits: quien reenvía la
  dirección reparte el acceso, y revocar es la única forma de cortarlo.
- El límite de peticiones de lectura pública (`public-read`, por IP) también
  cubre estas rutas, aunque adivinar un token no es viable.
- El alta de enlaces no es atómica respecto al tope: dos altas simultáneas
  pueden dejar 21. Se acepta; no protege nada.
