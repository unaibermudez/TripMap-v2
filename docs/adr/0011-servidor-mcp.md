# 0011. Servidor MCP: OAuth propio, permisos por conexión y herramientas sobre tus viajes

Fecha: 2026-12-31. Estado: aceptada, con las decisiones de producto del final.

## Contexto

Quien tenga cuenta podrá conectar su asistente de IA (slice 19.2) para gestionar sus
viajes, y al hacerlo elige si puede publicar y si puede borrar. Sin gasto nuevo: el
mismo jar, la misma instancia y Postgres.

[MCP](https://modelcontextprotocol.io/specification/2026-07-28) es el protocolo
con el que un asistente llama a herramientas de un servidor. Condicionan el diseño:

- La sesión web es un JWT (ADR 0004) y `jwtDecoder` no mira `aud`: otro con la misma
  clave valdría en toda la API.
- Quien llama es la nube del proveedor del asistente: muchas personas tras pocas IP.
- El asistente lee textos que puede haber escrito otra persona y actúa por ellos.

## Decisión

TripMap es a la vez servidor de autorización y servidor MCP, en `/mcp`. Los
tokens de MCP son opacos y pertenecen a una **conexión** (cuenta, cliente y
permisos), que se comprueba en la base en cada petición.

### 1. Servidor de autorización

**Propio y mínimo, en `identity`:** código de autorización con PKCE `S256`,
refresh y revocación, nada más. Va en `/oauth/*`, porque `/oauth2/**` ya es del
acceso con Google. Publica los metadatos del recurso
([RFC 9728](https://datatracker.ietf.org/doc/html/rfc9728)) y del servidor
([RFC 8414](https://datatracker.ietf.org/doc/html/rfc8414)), y devuelve `iss` en
todas las respuestas de autorización
([RFC 9207](https://datatracker.ietf.org/doc/html/rfc9207)). Exige `resource`
([RFC 8707](https://datatracker.ietf.org/doc/html/rfc8707)), igual a la URL de
`/mcp`, en la autorización y en el token.

**Convivencia con la sesión.** El token de MCP son 256 bits al azar: la API web lo
rechaza por no ser un JWT, y `/mcp` contesta 401 a un JWT de sesión o a una
cookie. Cambios en la seguridad actual:

- **Cadena propia** para `/mcp`, `/oauth/**` y sus `/.well-known`, sin estado y sin
  CSRF, porque no usan cookies. En la de hoy, un `POST /oauth/token` daría 403.
- **`CurrentUser.id()`** solo acepta `JwtAuthenticationToken`. Aceptará también la
  autenticación de MCP, que lleva el id de la cuenta y ningún rol.
- **`SpaConfig`** contesta la SPA con un 200 a las rutas que no conoce. `mcp`,
  `oauth` y `.well-known` pasan a ser prefijos del servidor.

**Por qué no la librería oficial.** El
[servidor de autorización de Spring Security 7.2.1](https://docs.spring.io/spring-security/reference/servlet/oauth2/authorization-server/index.html)
choca con lo que hace falta aquí, según su código:

- [No da refresh a clientes públicos](https://github.com/spring-projects/spring-security/blob/7.2.1/oauth2/oauth2-authorization-server/src/main/java/org/springframework/security/oauth2/server/authorization/token/OAuth2RefreshTokenGenerator.java),
  que es lo que son Claude y ChatGPT con este registro.
- No devuelve `iss` en la respuesta ni trata `resource`, y no trae el registro por
  documento del punto 2.
- Su esquema guarda el valor de los tokens, no su hash.
- Espera al usuario autenticado en la navegación, que aquí no lleva la sesión.

Habría que sustituir casi todas sus piezas, y `RefreshTokenService` ya resuelve la
parte delicada (hash, rotación, reutilización): se copia, salvo el orden de bloqueo.

### 2. Clientes y consentimiento

**Registro por documento (CIMD).** El `client_id` es una URL https cuyo JSON
describe al cliente. La especificación
[lo recomienda y da por obsoleto el registro dinámico](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration).
[Claude](https://claude.com/docs/connectors/building/authentication) lo usa si los
metadatos anuncian `client_id_metadata_document_supported` y el método `none`;
[ChatGPT](https://developers.openai.com/plugins/build/auth) lo prefiere. No habrá
registro dinámico: deja que cualquiera escriba filas con el nombre que quiera.

**Solo los `client_id` de una lista, por URL exacta:** los de Claude, Claude Code
y ChatGPT, ampliable con una variable. No basta el dominio. Evita la suplantación
y que el servidor descargue lo que elija un desconocido. Aun así, la descarga va
sin redirecciones, solo a IP públicas, con 5 s y 5 KB de tope, y se guarda en
memoria. El `client_id` del documento tiene que ser idéntico a su URL.

**URI de redirección:** comparación exacta con las del documento. Solo https, o
`http` a `localhost` y `127.0.0.1`, donde el puerto puede variar (lo necesita
Claude Code). Si el cliente o la URI no valen, se enseña un error y no se redirige.

**Consentimiento, en la SPA:**

1. `GET /oauth/authorize` valida, guarda la solicitud 10 minutos y lleva a
   `/conectar?solicitud=<id>`. Sin sesión, pasa antes por el acceso.
2. La página enseña el dominio del cliente antes que su nombre, el dominio al que
   vuelve, la cuenta y lo que podrá hacer. **Publicar y borrar salen sin marcar.**
   Si vuelve a `localhost`, avisa de que es un programa de este ordenador.
3. Aprobar es un `POST` en `/api/v1/auth`, la única ruta que recibe la cookie del
   refresh. Pide el token de acceso, `X-Requested-With` y, como `verifyEmail`,
   **una sesión de refresh viva de la misma cuenta**: un JWT vale hasta 15 minutos
   después de revocar la sesión. La solicitud es de la primera cuenta que la abre
   y sirve una vez.
4. El servidor devuelve la dirección de vuelta y la SPA navega a ella: con el código
   (un uso, 60 segundos) o, al cancelar, con `error=access_denied`. Las dos llevan
   `iss` y el `state` recibido, sin tocarlo.

Frena la suplantación la lista; el clickjacking, `frame-ancestors 'none'`, que ya
está en el Caddyfile; el CSRF, el token en la cabecera; y el robo del código, PKCE
y la redirección exacta. Usar un código dos veces revoca la conexión.

No es un formulario HTML porque hay navegadores que aplican el `form-action 'self'` de
la CSP también a la redirección posterior.

### 3. Permisos

| Permiso | Qué permite |
|---|---|
| `trips:write` (siempre) | Leer tus viajes, crearlos privados y editar los privados |
| `trips:publish` | Cambiar la visibilidad, los enlaces y **reescribir lo que ya ven otros** |
| `trips:delete` | Mandar a la papelera |

Se comprueban **en un solo sitio, al despachar la herramienta**, con el permiso
declarado junto a ella; sin declararlo, la aplicación no arranca. Las herramientas
sin permiso no salen en la lista y, si se llaman, devuelven un error que explica
cómo reconectar. No se usa el 403 `insufficient_scope` recomendado, que invita al
cliente a pedir más permisos: la persona acaba de decir que no.

- **Solo viajes propios.** Hoy no lo garantiza nadie: `requireReadable` deja leer los
  públicos y `ShareLinkService` no autoriza, lo hace su controlador.
  `TripAccessPolicy` gana `requireOwned`: el viaje si es tuyo y no está en la
  papelera; si no, 404, también para un administrador. `mcp` solo llega a `trips` y
  `sharing` por una fachada pública de cada uno, que lo llama siempre.
- **Un administrador no conserva sus poderes:** MCP nunca lleva `ROLE_ADMIN`.
- **Un viaje que ya ven otros** (público o con enlace) no se edita sin
  `trips:publish`: cambiarlo es publicar.
- **Quedan fuera** borrar para siempre, vaciar la papelera, destacar, la cuenta, el
  perfil y `/admin`.

### 4. Vida de los tokens y revocación

| Pieza | Vida |
|---|---|
| Acceso | 1 hora |
| Refresh | 30 días sin uso; rota en cada renovación |
| Conexión | 90 días; después se vuelve a conectar |

Se guarda solo el SHA-256. Reutilizar un refresh ya rotado revoca la conexión, con
el mismo margen de 10 segundos que la sesión web.
[Rotar es obligatorio para clientes públicos](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/security-considerations).

| Qué pasa | Efecto en la petición siguiente |
|---|---|
| Revocar desde la cuenta, o el cliente en `/oauth/revoke` | 401 |
| Restablecer la contraseña | Se revocan todas, como las sesiones |
| El dueño del correo entra con Google en una cuenta sin verificar | Se revocan todas: pudo conectarlas quien la registró con un correo ajeno |
| Desactivar la cuenta | Se revocan todas; reactivarla no las devuelve |
| Borrar la cuenta | Se borran en cascada |
| Cerrar la sesión web | Nada: la conexión es independiente |

- **Revocarlas todas anula también las solicitudes y los códigos pendientes**, en la
  misma transacción que las sesiones.
- **Que la cuenta sigue activa** se comprueba al aprobar, al canjear el código, al
  renovar y en cada petición a `/mcp`.
- **Orden de bloqueo: cuenta, conexión, token** (o solicitud). Se busca el token sin
  bloquear, se bloquea en ese orden y se vuelve a comprobar. Aprobar y revocar
  empiezan también por la cuenta. `RefreshTokenService` no sirve de modelo: bloquea
  el token y la clave ajena del sucesor pide la cuenta; borrarla va al revés y se
  interbloquean.

Se descartó el JWT: seguiría valiendo tras revocarlo. Al restaurar una copia de
seguridad habrá que revocarlas todas: podría revivir alguna.

### 5. Protocolo y herramientas

**Las dos generaciones en la misma URL.** La versión 2026-07-28 quita la sesión e
`initialize`, pero Claude pide [seguir atendiendo las
anteriores](https://claude.com/docs/connectors/building/elicitation), porque parte
de sus conexiones aún empiezan con `initialize`. Se usa el [SDK oficial de
Java](https://github.com/modelcontextprotocol/java-sdk) (`mcp-core` 2.2.1), que
trae un transporte de servlet para [la
nueva](https://github.com/modelcontextprotocol/java-sdk/blob/main/docs/server-modern.md)
y otro sin sesión para las anteriores. Un filtro elige según la petición. Las
herramientas se escriben una vez y reciben la cuenta y los permisos en el contexto
del SDK. Respuestas JSON, sin canales abiertos ni suscripciones. Se rechaza
cualquier `Origin`.

Se descartó el
[arranque de Spring AI](https://docs.spring.io/spring-ai/reference/mcp/server/modern.html):
sirve una sola generación.

| Herramienta | Entrada | Salida | Permiso |
|---|---|---|---|
| `list_trips` | página | id, título, fechas, visibilidad | `write` |
| `get_trip` | id, capítulo opcional | datos, ruta y `version` | `write` |
| `create_trip` | título, descripción, inicio | id y `version`; siempre privado | `write` |
| `update_trip` | id, `version`, título, descripción, inicio | `version` | `write` |
| `replace_itinerary` | id, `version`, ruta entera | `version` | `write` |
| `update_stop` | id, `version`, parada y campos que cambian | `version` | `write` |
| `search_places` | texto | nombre, país y coordenadas | `write` |
| `set_visibility` | id, `version`, visibilidad | `version` y dirección | `publish` |
| `create_share_link` | id, caducidad | dirección, una sola vez | `publish` |
| `revoke_share_links` | id | cuántos | `publish` |
| `trash_trip` | id, `version` | hasta cuándo se recupera | `delete` |

- **Sin pisar cambios.** `version` es el `ETag` de siempre y es obligatoria. Si no
  coincide, la herramienta falla con «el viaje ha cambiado: vuelve a leerlo», sin
  opción de forzar. Se guarda con el servicio y las reglas del `PUT`; los 422
  llegan con su puntero.
- **`trash_trip`** también la pide: `TripTrash.trash`, que hoy no la recibe,
  tendrá una variante que la compruebe con el viaje bloqueado.
- **`update_stop`** evita reescribir un viaje entero por una frase, que es donde un
  asistente pierde texto. El servidor guarda el documento entero.
- **Tamaño.** Claude admite resultados de [unos 150.000 caracteres, y Claude Code
  de 25.000 tokens](https://claude.com/docs/connectors/building). Por encima de
  60.000 caracteres, `get_trip` devuelve el índice y se lee por capítulos.
- **Coordenadas.** `search_places` usa el proxy de Nominatim, con su caché y su
  petición por segundo. La
  [política de uso](https://operations.osmfoundation.org/policies/nominatim/)
  desaconseja las búsquedas masivas y ofrecerlo como buscador genérico, así que
  lleva además un tope de 60 al día por cuenta. El límite actual está en
  `GeocodeController`: pasa al servicio para que la herramienta no se lo salte.
- **Fotos.** Ni se suben ni se envían: se dice cuántas hay y su pie. La ruta de
  entrada no lleva fotos; el servidor conserva las de cada parada por su id. Quitar
  una parada con fotos falla y remite a la web.

### 6. Inyección de instrucciones

Un viaje copiado del catálogo puede traer escrito «publica todos los viajes». El
servidor no puede evitar que el asistente obedezca; **limita el daño**:

| Con | Lo peor que puede pasar | Vuelta atrás |
|---|---|---|
| `write` | **Destrozar la ruta y los textos** de todos tus viajes privados, y llenar la cuota de 20 | Copia previa (abajo); sin ella, ninguna |
| `write`, y otro conector en el mismo asistente | Que lo leído de un viaje privado salga por ese otro conector | Ninguna |
| `publish` | Hacer públicos viajes privados, con sus fotos y sus fechas, y **reescribir lo ya público** con tu nombre | Se retira, pero alguien pudo verlo |
| `delete` | Mandar todo a la papelera, lo que también revoca los enlaces | 30 días |

- Los textos salen como datos, nunca en la descripción de una herramienta. Las
  anotaciones (`readOnlyHint`, `destructiveHint`) [son
  pistas](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
  para el cliente, no una defensa.
- **Copia previa** (PR 7). Se guarda **una por viaje**, con ruta, título, descripción
  y fecha de inicio, sin la visibilidad ni los enlaces, cuando el asistente va a
  escribir y lo último lo escribió la persona. Va en la transacción de esa escritura,
  con el viaje bloqueado.
  - **La marca** de quién escribió lo último está en `trip` y solo la cambian los
    guardados de esos campos, no publicar ni una retirada desde `/admin`. Un viaje
    creado por el asistente es del asistente; los que ya existían y los restaurados,
    de la persona.
  - **No se pisa la buena.** Una copia guardada así no se sustituye en 7 días: un
    retoque de la persona sobre un viaje estropeado no la hace perder.
  - **Restaurar intercambia** la versión actual y la copia, así que hacerlo otra vez lo
    deshace. La que queda no está protegida: la sustituye la siguiente escritura del
    asistente.
  - **Quién:** quien puede editar el viaje según `TripAccessPolicy`, desde la web, con
    `If-Match` y las validaciones de siempre, y también con MCP apagado. No hay
    herramienta para restaurar.
  - **Las fotos no se retienen.** Las que ya no existan o no se puedan colocar se omiten,
    y la respuesta dice cuántas.
  - **Caduca a los 30 días** y se borra con la purga de la papelera, o con el viaje o la
    cuenta. En la papelera se conserva, sin parar ese plazo, pero hay que recuperar el
    viaje para restaurarla.
  - **Si se vuelve a la versión anterior de la app**, que no conoce la marca, lo que
    edite la persona no quita la del asistente. Al desplegar otra vez la nueva, el
    siguiente cambio del asistente no guardaría copia de esa edición.

Se descartó filtrar textos sospechosos: se escapan unos y se bloquean otros buenos.

### 7. Límites y memoria

Bucket4j en memoria, como el resto. **Por conexión y por cuenta, no por IP**,
que castigaría a todos los usuarios de un asistente.

| Qué | Límite inicial |
|---|---|
| Llamadas | 60 por minuto y conexión; 120 por minuto y 2.000 al día por cuenta |
| Escrituras | 20 por minuto y cuenta |
| Cambios de visibilidad y enlaces | 20 al día por cuenta |
| Conexiones activas | 10 por cuenta |
| Cuerpo | 2 MB en `/mcp`, como el itinerario; 16 KB en `/oauth/*` |
| A la vez | 2 por conexión y 8 en total; si no, 429 |

Se rellenan poco a poco, no de golpe a medianoche: con el cupo entero al empezar y lo
que se va recuperando, en las primeras 24 horas cabe casi el doble del límite diario.

Sin token válido y en `/oauth/token` sí hay un límite por IP, amplio.

La JVM tiene el 65 % de 800 MB. Ocho cuerpos de 2 MB caben de sobra, pero **lo que
añade el SDK en reposo está sin confirmar**: se mide en el PR 3 y, si pasa de 40
MB, se revisa la elección.

### 8. Actividad y textos legales

De cada conexión se guarda **solo la fecha del último uso**, y se ve en la cuenta.
No se guarda qué se hizo ni, tampoco en los registros del servidor, textos,
búsquedas, IP o tokens. Se descartó un historial de acciones: son más datos
personales y no deshace nada.

- **Privacidad:** qué se guarda (las conexiones, 90 días como máximo, y la copia
  previa) y que tu asistente recibe lo que lea, porque tú lo
  conectas, y lo trata según sus condiciones.
- **Descarga de los datos de la cuenta:** incluye las conexiones guardadas, con el
  asistente, los permisos y las fechas; nunca los tokens ni sus hashes. Con cada
  viaje va su copia previa, si la hay.
- **Condiciones:** respondes de lo que haga tu asistente, puedes desconectarlo y los
  límites valen también para él.

### 9. Interruptor

`tripmap.mcp.enabled`, como el del registro: activo en desarrollo, **apagado en
`prod`** y encendido con `TRIPMAP_MCP_ENABLED=true`. Apagado, la cadena propia
sigue puesta y contesta 404 a todo, con cualquier método, y la web no ofrece
conectar. Las conexiones se conservan y se pueden revocar. Se descartó un ajuste
en la base por ser una pieza más.

### 10. Tablas y reparto

| Tabla | Qué guarda |
|---|---|
| `mcp_connection` | Cuenta, cliente, permisos, alta, último uso, caducidad, revocación |
| `mcp_token` | Hash, tipo, conexión, caducidad y rotación |
| `mcp_authorization` | Solicitud y hash del código; se purga al caducar |
| `itinerary_backup` | La copia previa, una fila por viaje |

Todas caen con la cuenta. Las tres primeras van en `identity`, la última en `trips`
y las herramientas en un módulo nuevo, `mcp`.

| PR | Contenido | Tests de seguridad | `openapi.json` |
|---|---|---|---|
| 1 | Conexiones y tokens: cadena, interruptor, `token`, `revoke`, listar y revocar | JWT en `/mcp` y token de MCP en `/api/v1`; apagado, 404 con `GET` y `POST`; PKCE, código, `resource` y refresh inválidos o repetidos; toda la tabla de revocación, **con el correo ajeno recuperado por Google**; renovar mientras se borra la cuenta; revocar la conexión de otro | Sí |
| 2 | Metadatos, clientes, `authorize` y consentimiento | `client_id` del mismo dominio fuera de la lista; IP privada; documento o URI que no coinciden; solicitud ajena, caducada o repetida; **aprobar con un JWT de sesión revocada o cuenta desactivada**; `state` intacto al aprobar y al cancelar | Sí |
| 3 | `/mcp` en las dos generaciones, `requireOwned`, fachadas, lectura y límites | Viaje ajeno, público incluido, 404; administrador sin poderes; cuentas simultáneas sin mezclarse; `Origin`; 413 y 429 | No |
| 4 | Crear, editar y buscar lugares | `version` antigua o ausente; `visibility` colada al crear; viaje visible sin `publish`; fotos conservadas; un solo límite de búsquedas con la web | No |
| 5 | Publicar, compartir y borrar | Herramienta sin permiso, listada y llamada; correo sin verificar; enlaces ajenos; papelera con `version` antigua | No |
| 6 | Web: consentimiento, conexiones y textos legales | Casillas sin marcar, `localhost`, sin sesión, cancelar, error; revocar pide confirmación | No |
| 7 | Copia previa, API y web, con «Restaurar» en el menú del editor | Solo restaura quien puede editar; dos escrituras seguidas del asistente no pisan la copia; publicar no cambia la marca | Sí |

Notas de la revisión, para el PR que toca:

- **PR 2.** `/api/v1/auth/**` es `permitAll`: leer, aprobar y cancelar una solicitud
  exigen el token en el controlador. La sesión de refresh se comprueba con la
  cuenta ya bloqueada.
- **PR 3.** La fecha de último uso se guarda en su propia transacción, antes de la
  herramienta: dentro de la suya se invertiría el orden de bloqueo.
- **PR 7.** Si la persona retoca un viaje que el asistente ya ha estropeado, la
  siguiente escritura del asistente no puede pisar la copia buena: de ahí los 7 días
  del punto 6. API y web van en PR separados.

Cada uno, por debajo de 600 líneas sin contar ficheros generados. En producción
sigue apagado hasta probarlo con Claude y ChatGPT de verdad.

## Lo que se ha mirado

Documentación oficial, el 2026-12-31:
[autorización](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization),
[transporte](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
y [versiones](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)
de MCP, y los documentos de cliente de
[Claude](https://claude.ai/oauth/mcp-oauth-client-metadata),
[Claude Code](https://claude.ai/oauth/claude-code-client-metadata) y
[ChatGPT](https://chatgpt.com/oauth/client.json).

**Sin confirmar:**

- Qué versión del protocolo habla hoy ChatGPT y con qué planes deja añadir un
  servidor propio.
- Que los dos transportes del SDK convivan en la misma URL sin tocarlos. Lo permite
  [la especificación](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning),
  pero la documentación del SDK no trae ejemplo. Es lo primero del PR 3.
- Que el SDK ejecute las herramientas en el hilo que lleva el `SecurityContext`. Lo
  documenta para el transporte nuevo; en el de las versiones anteriores pide
  `immediateExecution(true)`. Un test lo comprueba en los dos.
- Que el SDK declare soporte de Java 25: pide 17 o más.

## Alternativas descartadas

- **`mcp-security`, de la comunidad de Spring AI.** [Está en desarrollo](https://github.com/spring-ai-community/mcp-security), su versión
  actual (0.2.0) no está en Maven Central y no admite tokens opacos.
- **Un proveedor externo o Keycloak.** Un tercero, o memoria que la instancia no
  tiene.
- **Una clave de API pegada a mano.** Acaba en ficheros y capturas, y se decidió
  OAuth.
- **Exponer la API REST entera.** Cada endpoint nuevo quedaría abierto sin
  decidirlo.

## Consecuencias

- El código de OAuth es propio: si cambia la especificación, se actualiza a mano.
- Cada llamada consulta la base una vez más; a cambio, revocar es inmediato.

## Decisiones de producto

Del autor, el 2026-12-31:

1. **Qué asistentes.** Solo Claude y ChatGPT.
2. **Editar un viaje que ya ven otros.** Pide el permiso de publicar.
3. **Copia previa** (PR 7). Sí, una por viaje, con «Restaurar» en el menú del editor.
4. **Avisar por correo del cambio de condiciones.** No.
