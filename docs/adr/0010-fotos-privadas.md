# 0010. Fotos privadas: cookie de sesión propia y permiso por foto en los enlaces

Fecha: 2026-12-31. Estado: aceptada.

## Contexto

`GET /media/{id}/{variant}` servía cualquier foto a quien tuviera su dirección,
con un año de caché `immutable`. Un `<img>` no puede mandar el token de acceso,
que vive en memoria (ADR 0004), y quien abre un enlace compartido no tiene
sesión. Quitar el acceso (revocar, volver a privado, retirar desde `/admin`,
desactivar la cuenta) tiene que valer en la petición siguiente.

## Decisión

Cada petición a `/media` pregunta a la base si quien la hace puede ver la foto.
Lo que viaja en ella solo dice quién es; nunca basta por sí solo.

- **Quién puede.** Quien puede leer alguno de los viajes que la contienen,
  según `TripAccessPolicy` (un administrador, por tanto, como hasta ahora), y
  quien la subió, aunque no esté en ninguna parada. Si no, el mismo 404 que si
  no existiera. `trips.PhotoAccess` reúne los viajes; la política decide.
- **Con sesión:** la cookie `tripmap_media`, puesta y borrada junto al refresh:
  `HttpOnly`, `Secure`, `SameSite=Strict` y `Path=/media`. Lleva la familia del
  refresh y su firma, y vale mientras esa familia siga abierta y la cuenta
  activa.
- **Con enlace:** la vista de `/s/{token}` devuelve cada `src` con
  `?link=<id del enlace>.<firma>`. La firma ata el enlace a esa foto, así que
  copiar su dirección no da ni el token, ni el viaje, ni otra foto. Se comprueba
  que el enlace siga vigente, que su viaje no sea privado y que la contenga.
- **La clave** de las dos firmas (HMAC-SHA256) se deriva de la privada del JWT.
  No hay otro secreto que crear.
- **En qué viajes está** se busca por el `src` en `stop.photos`, con un índice
  GIN. Vale para las fotos de las semillas, que no tienen fila en `photo`.
- **El permiso nunca se guarda:** `PUT /itinerary` le quita la consulta a los
  `src` de `/media` antes de validar. Además rechaza (422) poner en un viaje una
  foto ajena que no puedes ver: si no, quien conserva una dirección recuperaría
  el acceso con un viaje propio. Las que ya están en el viaje se admiten siempre.
  Una sin fila en `photo` y que no está en ningún viaje no se sabe de quién es:
  solo la coloca un administrador, dueño de las semillas, para poder deshacer.
  Eso no le deja ver en `/media` nada más que antes.

### Caché

| Foto | `Cache-Control` | Por qué |
|---|---|---|
| Pública | `private, max-age=604800` | Una semana sin preguntar; después, un 304. Sin `immutable` ni el año de antes, que dejaban la copia servida mucho después de despublicar |
| Las demás | `private, no-cache` | El navegador la guarda, pero pregunta cada vez |

El `ETag` es el nombre de la variante, porque el fichero de una dirección no
cambia. El 304 se contesta después de comprobar el permiso y sin leer el almacén.

## Lo que se ha mirado

- **CSRF:** `/media` solo tiene `GET` sin efectos, y la cookie no sirve en
  `/api`. Con `Strict`, otra web no puede ni pintar la foto con tu sesión.
- **`Referer`:** `/s/` ya va con `no-referrer`, y el permiso no contiene el token.
- **Varias pestañas:** comparten la cookie, y renovar la sesión no cambia la
  familia. Cerrar sesión en una la cierra en todas.
- **Visor abierto con el token de acceso caducado:** las fotos siguen, porque la
  cookie dura lo que el refresh y no 15 minutos.
- **Logs:** Caddy no guarda registro de accesos. Si se activa, un permiso en él
  abre una foto y solo mientras viva el enlace.
- **Viaje en la papelera** (slice 19.1): si la foto no está en ningún viaje vivo,
  solo la ve el dueño del viaje, ni quien la subió ni un administrador.

## Alternativas descartadas

- **Direcciones firmadas con caducidad:** revocar tardaría lo que la firma, y
  cambian de dirección, con lo que el navegador no aprovecha su caché.
- **La cookie del refresh con más `Path`:** mandaría la credencial que renueva la
  sesión en cada foto.
- **Una cookie para los enlaces:** dos enlaces abiertos a la vez se pisan, y la
  vista previa de una aplicación de mensajería no manda cookies.
- **`fetch` con el token y `blob:`:** se pierden `srcset`, la precarga y la caché.
- **Una tabla foto-viaje:** habría que rellenarla y mantenerla al día con cada
  guardado; el índice da lo mismo sin poder desviarse.

## Consecuencias

- Cada foto cuesta una consulta más, y las no públicas, una petición por vista
  aunque conteste 304. Cuentan para el límite de `/media` (600 por minuto e IP).
- Copiar una idea copia sus fotos, así que quien la copió las sigue viendo cuando
  la original se retira. Si quita una de su copia después de eso, ya no puede
  volver a ponerla.
- Un navegador que ya descargó una foto conserva su copia: hasta una semana las
  públicas, y hasta un año las de antes de este cambio.
- Quien tenga la web abierta al desplegar recibe la cookie al renovar la sesión,
  en menos de 15 minutos. Hasta entonces no ve sus fotos privadas.
- Cambiar la clave del JWT invalida las cookies (hasta renovar la sesión) y los
  permisos ya puestos en una página (hasta recargarla).
