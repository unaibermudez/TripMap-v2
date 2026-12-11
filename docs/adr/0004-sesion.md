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
- **Refresh (slice 1.2):** token opaco, guardado como hash en
  `refresh_token`, en una cookie `HttpOnly; Secure; SameSite=Strict;
  Path=/api/v1/auth`, rotado en cada uso y con detección de reutilización por
  familia. `SessionIssuer` es el único sitio que abre sesiones: ahora emite
  solo el token de acceso y en 1.2 añadirá la cookie. El acceso con Google
  acabará llamando a lo mismo.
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
  respuesta.
- **CSRF:** desactivado en `/api/**`. Con el token en la cabecera
  `Authorization` el navegador no manda credenciales por su cuenta, así que
  otra web no puede hacer peticiones autenticadas. La cookie de refresh sí va
  sola, pero solo a `/api/v1/auth`, y `SameSite=Strict` impide que salga en
  peticiones iniciadas desde otro sitio; la respuesta del refresh es un JSON
  que otro origen no puede leer sin CORS, que no está activado.
- **Errores:** los 401 y 403 de Spring Security salen como ProblemDetail, con
  la cabecera `WWW-Authenticate` de RFC 6750; el detalle distingue «falta el
  token» de «no es válido o ha caducado» para que el cliente sepa si renovar.

## Consecuencias

- La API no guarda sesión: cada petición se valida con la clave pública, sin
  ir a la base de datos.
- Un token emitido vale hasta que caduca aunque la cuenta se desactive o
  cambie de rol: como mucho 15 minutos. `/me` sí lee la base de datos.
- Cambiar la clave invalida todos los tokens de acceso; con el refresh (1.2)
  el cliente solo tiene que renovar.
- Cualquier ruta de `/api/**` que no sea `/api/v1/auth/**` ni
  `/api/v1/public/**` pide token, incluidas las que no existen (401 antes que
  404). El contrato OpenAPI marca con el esquema `bearer` las operaciones
  según esas mismas reglas.
- Los módulos obtienen el usuario con `identity.CurrentUser.id()`, sin saber
  cómo entró.
