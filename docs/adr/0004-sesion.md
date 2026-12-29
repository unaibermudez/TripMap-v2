# 0004. Sesión: JWT de acceso, refresh en cookie y Argon2id

Fecha: 2026-12-11. Estado: aceptada.

## Contexto

La v2 tiene cuentas. La SPA y la API se sirven desde el mismo origen (el jar
de Spring detrás de Caddy), se entra con contraseña o con Google (slice 1.3) y
la API tiene que poder probarse igual desde Swagger que con curl. Solo hay una
instancia y ningún proveedor de identidad externo.

## Decisión

- **Token de acceso:** JWT RS256 de 15 minutos que emite la propia API con
  `NimbusJwtEncoder` y valida el resource server de Spring Security con la
  clave pública. Lleva `iss`, `sub` (el UUID del usuario), `roles`, `iat`,
  `exp` y `jti`, y en la cabecera `kid` (la huella JWK de la clave). Se
  aceptan 30 segundos de desfase de reloj. El cliente lo guarda solo en
  memoria: nunca en `localStorage`, donde un XSS podría leerlo.
- **Refresh (slice 1.2):** token opaco de 256 bits aleatorios en base64url;
  en `refresh_token` solo se guarda su SHA-256. Va en la cookie
  `tripmap_refresh` con `HttpOnly; Secure; SameSite=Strict;
  Path=/api/v1/auth` y un `Max-Age` igual a lo que le queda de vida. Cada
  token vive 30 días y la sesión (la familia) 90 como mucho, aunque se
  renueve: el sucesor nunca caduca después que la familia. `SessionIssuer` es
  el único sitio que abre sesiones (login y, en 1.3, Google): crea una familia
  nueva, pone la cookie y devuelve el token de acceso.
- **Rotación y reutilización:** `POST /auth/refresh` bloquea la fila del token
  (`SELECT ... FOR UPDATE`), lo marca revocado con `replaced_by` apuntando a
  su sucesor y responde como el login. Dos renovaciones simultáneas con el
  mismo token se ejecutan una tras otra y solo la primera crea sucesor.
  Presentar un token ya rotado es una reutilización: alguien tiene una copia,
  así que se revoca toda la familia y se responde 401. La excepción es la
  ventana de gracia (10 segundos): dentro de ella es otra pestaña que renovó a
  la vez, y se responde 401 sin revocar nada **y sin borrar la cookie**,
  porque el navegador ya puede tener la nueva y borrarla cerraría la sesión.
  El cliente solo tiene que reintentar. Token desconocido, caducado o de una
  cuenta desactivada (en este caso se revoca la familia): 401 y se borra la
  cookie. Sin cookie no hay sesión que renovar y la respuesta es 204, no 401:
  es lo que hace cualquier visitante al abrir la web, y un 401 ensuciaba la
  consola (2026-12-14).
- **Logout:** revoca la familia de la cookie, si la hay, y la borra; 204
  siempre. Los refresh caducados hace más de 7 días se borran cada noche.
- **Clave RSA:** par de 2048 bits o más en PEM (`tripmap.jwt.private-key` y
  `public-key`, por variable de entorno en producción). Sin configurar, la API
  genera un par en memoria al arrancar y lo avisa en el log; con el perfil
  `prod` no arranca. Al arrancar se comprueba que las dos claves son del mismo
  par.
- **Contraseñas:** Argon2id con los parámetros mínimos de OWASP (19 MiB, 2
  iteraciones, 1 hilo), algo por encima de `defaultsForSpringSecurity_v5_8()`.
  Entre 10 y 128 caracteres y sin reglas de composición (NIST SP 800-63B). El
  email se guarda sin espacios y en minúsculas.
- **Login:** un único error (401, `urn:tripmap:problem:invalid-credentials`)
  para email inexistente, contraseña incorrecta, cuenta sin contraseña (solo
  Google) y cuenta desactivada. Cuando no hay hash con el que comparar se
  compara con uno señuelo, para que el tiempo de respuesta tampoco delate qué
  emails existen.
- **Registro:** responde **202 sin cuerpo** tanto si crea la cuenta como si
  el email ya existía (en ese caso no cambia nada). No devuelve token: después
  se entra con `/login`. Un 409 diría a cualquiera qué emails tienen cuenta, y
  un 201 sería falso cuando no se crea nada. En M4, cuando el alta pida
  verificar el email, el 202 ya significa lo correcto («mira tu correo») y al
  dueño de una cuenta existente se le podrá avisar por correo en vez de por la
  respuesta. El alta pide también un username, que es público: si está ocupado
  sí se dice (409). Para que eso no delate el email, con uno existente se
  comprueba igual y se aparta para esa cuenta; si quedara libre, volver a
  pedirlo diría que el alta no se hizo (2026-12-29).
- **CSRF:** desactivado en `/api/**`. Con el token en la cabecera
  `Authorization` el navegador no manda credenciales por su cuenta, así que
  otra web no puede hacer peticiones autenticadas. La cookie de refresh sí va
  sola, pero solo a `/api/v1/auth`, y `SameSite=Strict` impide que salga en
  peticiones iniciadas desde otro sitio; la respuesta del refresh es un JSON
  que otro origen no puede leer sin CORS, que no está activado. Como defensa
  en profundidad (navegadores antiguos sin `SameSite`, o un subdominio
  comprometido, que cuenta como el mismo sitio), refresh y logout exigen la
  cabecera `X-Requested-With: tripmap` y si falta responden 403
  (`urn:tripmap:problem:missing-csrf-header`). Un formulario no puede poner
  cabeceras y un `fetch` de otro origen que la ponga necesita un preflight
  de CORS que la API no concede. Se eligió la cabecera antes que comprobar
  `Origin` o `Sec-Fetch-Site` porque no depende de lo que mande cada
  navegador ni de cómo los reescriba un proxy, y se prueba igual con curl.
- **Registro abierto o cerrado:** `tripmap.registration.enabled`, abierto por
  defecto y cerrado en el perfil `prod` (`TRIPMAP_REGISTRATION_ENABLED` lo
  abre). Cerrado, `POST /auth/register` responde 403
  (`urn:tripmap:problem:registration-closed`); en 1.3 cierra también el alta
  con Google. Entrar con una cuenta existente sigue funcionando.
- **Errores:** los 401 y 403 de Spring Security salen como ProblemDetail, con
  la cabecera `WWW-Authenticate` de RFC 6750; el detalle distingue «falta el
  token» de «no es válido o ha caducado» para que el cliente sepa si renovar.

## Consecuencias

- La API no guarda sesión: cada petición se valida con la clave pública, sin
  ir a la base de datos.
- Un token emitido vale hasta que caduca aunque la cuenta se desactive o
  cambie de rol: como mucho 15 minutos. `/me` sí lee la base de datos.
- Cambiar la clave invalida todos los tokens de acceso; con el refresh el
  cliente solo tiene que renovar.
- Desactivar una cuenta corta su sesión en la siguiente renovación (como
  mucho, los 15 minutos del token de acceso).
- El cliente (1.9) tiene que hacer una sola renovación a la vez y reintentar
  una vez ante un 401 que no borra la cookie.
- Cualquier ruta de `/api/**` que no sea `/api/v1/auth/**` ni
  `/api/v1/public/**` pide token, incluidas las que no existen (401 antes que
  404). El contrato OpenAPI marca con el esquema `bearer` las operaciones
  según esas mismas reglas.
- Los módulos obtienen el usuario con `identity.CurrentUser.id()`, sin saber
  cómo entró.
