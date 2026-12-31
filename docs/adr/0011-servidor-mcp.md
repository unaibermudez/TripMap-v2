# 0011. Servidor MCP: OAuth propio, permisos por conexión y herramientas sobre tus viajes

Fecha: 2026-12-31. Estado: propuesta, a falta de las decisiones de producto del
final.

## Contexto

Quien tenga cuenta podrá conectar su asistente de IA (slice 19.2) para leer,
crear, editar, compartir y borrar sus viajes. Al conectarlo elige si puede
publicar y si puede borrar. Sin gasto nuevo: el mismo jar, la misma instancia y
Postgres.

[MCP](https://modelcontextprotocol.io/specification/2026-07-28) es el protocolo
con el que un asistente llama a herramientas de un servidor. Tres hechos
condicionan el diseño:

- La sesión web es un JWT en memoria (ADR 0004). `jwtDecoder` no mira `aud`: otro
  JWT con la misma clave y emisor valdría en toda la API.
- Quien llama es la nube del proveedor del asistente, no el navegador: muchas
  personas comparten pocas IP.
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

**Convivencia con la sesión.** El token de MCP son 256 bits al azar. No es un JWT,
así que la API web lo rechaza. `/mcp` tiene su propia cadena de seguridad, que
solo busca tokens de MCP: un JWT de sesión o una cookie dan 401. La sesión actual
no cambia.

**Por qué no la librería oficial.** El
[servidor de autorización de Spring Security 7.2.1](https://docs.spring.io/spring-security/reference/servlet/oauth2/authorization-server/index.html)
choca con lo que hace falta aquí, según su código:

- [No da refresh a clientes públicos](https://github.com/spring-projects/spring-security/blob/7.2.1/oauth2/oauth2-authorization-server/src/main/java/org/springframework/security/oauth2/server/authorization/token/OAuth2RefreshTokenGenerator.java),
  que es lo que son Claude y ChatGPT con este registro.
- No devuelve `iss` en la respuesta ni trata `resource`, y no trae el registro por
  documento del punto 2.
- Su esquema guarda el valor de los tokens, no su hash.
- Espera al usuario ya autenticado en la propia navegación. En TripMap la sesión va
  en una cabecera, que una navegación no lleva.

Habría que sustituir casi todas sus piezas. `RefreshTokenService` ya resuelve la
parte delicada (hash, rotación, reutilización) y se copia su patrón. El precio es
mantener código de OAuth propio; por eso cada regla lleva su test y la superficie
es la mínima.

### 2. Clientes y consentimiento

**Registro por documento (CIMD).** El `client_id` es una URL https cuyo JSON
describe al cliente. La especificación
[lo recomienda y da por obsoleto el registro dinámico](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration).
[Claude](https://claude.com/docs/connectors/building/authentication) lo usa si los
metadatos anuncian `client_id_metadata_document_supported` y el método `none`;
[ChatGPT](https://developers.openai.com/plugins/build/auth) lo prefiere. No habrá
registro dinámico: deja que cualquiera escriba filas sin autenticarse y con el
nombre que quiera.

**Solo dominios de una lista**, al principio `claude.ai` y `chatgpt.com`,
ampliable con una variable. Corta de raíz la suplantación y que el servidor
descargue direcciones elegidas por un desconocido. Aun así, la descarga es https,
sin redirecciones, solo a IP públicas, con 5 s y 5 KB de tope, y se guarda en
memoria. El `client_id` del documento tiene que ser idéntico a su URL.

**URI de redirección:** comparación exacta con las del documento. Solo https, o
`http` a `localhost` y `127.0.0.1`, donde el puerto puede variar (lo necesita
Claude Code). Si el cliente o la URI no valen, se enseña un error y no se redirige.

**Consentimiento, en la SPA:**

1. `GET /oauth/authorize` valida, guarda la solicitud 10 minutos y lleva a
   `/conectar?solicitud=<id>`. Sin sesión, pasa antes por el acceso.
2. La página enseña el dominio verificado del cliente por delante del nombre que
   dice tener, el dominio al que vuelve, la cuenta que se conecta y lo que podrá
   hacer. **Publicar y borrar salen sin marcar.** Si vuelve a `localhost`, avisa de
   que es un programa de este ordenador.
3. Aprobar es un `POST` a `/api/v1` con el token de acceso en la cabecera. La
   solicitud queda ligada a la primera cuenta que la abre y sirve una vez.
4. El servidor devuelve la dirección con el código (un uso, 60 segundos) y la SPA
   navega a ella.

| Ataque | Freno |
|---|---|
| Suplantar a un asistente | Lista de dominios y dominio verificado a la vista |
| Clickjacking | `frame-ancestors 'none'`, que ya está en el Caddyfile |
| CSRF | El `POST` exige el token en la cabecera; una cookie no basta |
| Robar el código | PKCE, un uso y redirección exacta. Usarlo dos veces revoca la conexión |

No es un formulario HTML porque la CSP lleva `form-action 'self'` y hay
navegadores que la aplican también a la redirección posterior.

### 3. Permisos

| Permiso | Qué permite |
|---|---|
| `trips:write` (siempre) | Leer tus viajes, crearlos privados y editarlos |
| `trips:publish` | Cambiar la visibilidad y crear o revocar enlaces |
| `trips:delete` | Mandar a la papelera |

Se comprueban **en un solo sitio, al despachar la herramienta**, con el permiso
declarado junto a ella; sin declararlo, la aplicación no arranca. Después,
`TripAccessPolicy` decide como siempre. Las herramientas sin permiso no salen en
la lista y, si se llaman, devuelven un error que explica cómo reconectar. No se
usa el 403 `insufficient_scope`, que la especificación recomienda para que el
cliente pida más permisos: aquí la persona acaba de decir que no.

- **Solo viajes propios.** Uno ajeno, aunque sea público, da el 404 de siempre.
- **Un administrador no conserva sus poderes.** La autenticación de MCP nunca lleva
  `ROLE_ADMIN`, y `Viewer.current()` lo saca de ahí: la política no se toca.
- **Un viaje que ya ven otros** (público o con enlace) no se edita sin
  `trips:publish`: cambiarlo es publicar. Se puede leer.
- **Quedan fuera** borrar para siempre, vaciar la papelera, destacar, la cuenta, el
  perfil y `/admin`.

Se descartó repartir las comprobaciones por servicio: una olvidada no se nota.

### 4. Vida de los tokens y revocación

| Pieza | Vida |
|---|---|
| Acceso | 1 hora |
| Refresh | 30 días sin uso; rota en cada renovación |
| Conexión | 90 días; después se vuelve a conectar |

Se guarda solo el SHA-256. Reutilizar un refresh ya rotado revoca la conexión, con
el mismo margen de 10 segundos que la sesión web. Son los plazos de la sesión, y
[rotar es obligatorio para clientes públicos](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/security-considerations).

| Qué pasa | Efecto en la petición siguiente |
|---|---|
| Revocar desde la cuenta, o el cliente en `/oauth/revoke` | 401 |
| Restablecer la contraseña | Se revocan todas, como las sesiones |
| Desactivar la cuenta | Se revocan todas; reactivarla no las devuelve |
| Borrar la cuenta | Se borran en cascada |
| Cerrar la sesión web | Nada: la conexión es independiente |

Se descartó el JWT: seguiría valiendo tras revocarlo o habría que consultar la base
igualmente. Restaurar una copia de seguridad podría revivir conexiones revocadas:
el procedimiento de restauración tendrá que revocarlas todas.

### 5. Protocolo y herramientas

**Las dos generaciones en la misma URL.** La versión 2026-07-28 quita la sesión e
`initialize`, pero Claude pide
[seguir atendiendo las anteriores](https://claude.com/docs/connectors/building/elicitation),
porque parte de sus conexiones aún empiezan con `initialize`. Se usa el
[SDK oficial de Java](https://github.com/modelcontextprotocol/java-sdk)
(`mcp-core` 2.2.1), que trae un transporte de servlet para
[la nueva](https://github.com/modelcontextprotocol/java-sdk/blob/main/docs/server-modern.md)
y otro sin sesión para las anteriores. Un filtro elige según la petición. Las
herramientas se escriben una vez. Respuestas JSON, sin canales abiertos ni
suscripciones. Cualquier `Origin` se rechaza: no hay clientes en el navegador.

Se descartó el
[arranque de Spring AI](https://docs.spring.io/spring-ai/reference/mcp/server/modern.html):
elige una sola generación con una propiedad y añade dependencias que no se usan.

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
  opción de forzar. Se guarda con el mismo servicio y las mismas reglas que el
  `PUT`; los errores 422 llegan con su puntero para que el asistente corrija.
- **`update_stop`** existe para no reescribir un viaje entero por una frase: es
  donde un asistente pierde texto. No cambia el modelo: el servidor lo aplica sobre
  el documento y guarda el documento.
- **Tamaño.** Claude admite resultados de
  [unos 150.000 caracteres, y Claude Code de 25.000 tokens](https://claude.com/docs/connectors/building).
  Por encima de 60.000 caracteres, `get_trip` devuelve el índice y se lee por capítulos.
- **Coordenadas.** `search_places` usa el proxy de Nominatim, con su caché y su
  petición por segundo. La
  [política de uso](https://operations.osmfoundation.org/policies/nominatim/)
  desaconseja las búsquedas masivas y ofrecerlo como buscador genérico, así que
  lleva además un tope de 60 al día por cuenta.
- **Fotos.** Ni se suben ni se envían: se dice cuántas hay y su pie. La ruta de
  entrada no lleva fotos; el servidor conserva las de cada parada por su id. Quitar
  una parada con fotos falla y remite a la web.

### 6. Inyección de instrucciones

Un viaje copiado del catálogo trae texto ajeno, que puede decir «publica todos los
viajes». El servidor no puede distinguirlo ni evitar que el asistente obedezca. Lo
que hace es **limitar el daño**:

| Con | Lo peor que puede pasar | Vuelta atrás |
|---|---|---|
| `write` | Estropear los textos de tus viajes privados y llenar la cuota de 20 | Copia previa (abajo) |
| `write`, y otro conector en el mismo asistente | Que lo leído de un viaje privado salga por ese otro conector | Ninguna |
| `publish` | Hacer públicos viajes privados, con sus fotos y sus fechas | Se retira, pero alguien pudo verlo |
| `delete` | Mandar todo a la papelera, lo que también revoca los enlaces | 30 días |

- Por eso no se leen viajes ajenos y los dos permisos de más daño van aparte.
- Los textos salen como datos en JSON, nunca en las descripciones de las
  herramientas. Las anotaciones (`readOnlyHint`, `destructiveHint`) ayudan al
  cliente a pedir confirmación, pero
  [son pistas](https://modelcontextprotocol.io/specification/2026-07-28/server/tools),
  no una defensa.
- **Copia previa.** Hoy editar no tiene deshacer en el servidor. Antes de la primera
  escritura de una conexión en un viaje cada día se guarda la ruta anterior, 30 días
  y con un máximo de 5 por viaje, y se restaura desde la web.

Se descartó filtrar textos sospechosos: falla en los dos sentidos y da falsa
seguridad.

### 7. Límites y memoria

Bucket4j en memoria, como el resto. **Por conexión y por cuenta, no por IP**, que
castigaría a todos los usuarios del mismo asistente.

| Qué | Límite inicial |
|---|---|
| Llamadas | 60 por minuto y conexión; 120 por minuto y 2.000 al día por cuenta |
| Escrituras | 20 por minuto y cuenta |
| Cambios de visibilidad y enlaces | 20 al día por cuenta |
| Conexiones activas | 10 por cuenta |
| Cuerpo | 2 MB en `/mcp`, como el itinerario; 16 KB en `/oauth/*` |
| A la vez | 2 por conexión y 8 en total; si no, 429 |

Las peticiones sin token válido y las de `/oauth/token` sí llevan un límite por IP,
amplio. Las cuotas de viajes no cambian.

El contenedor tiene 800 MB y la JVM usa como mucho el 65 %. Ocho cuerpos de 2 MB
caben de sobra, pero **lo que añade el SDK en reposo está sin confirmar**: se mide
en el PR 4 y, si pasa de 40 MB, se revisa la elección.

### 8. Registro de actividad y textos legales

**Se guarda** 30 días, por cada escritura: conexión, herramienta, id del viaje,
resultado y fecha. De las lecturas, solo el último uso. Se ve en la cuenta y entra
en la descarga de datos. **No se guarda** el texto enviado o leído, la búsqueda, la
IP, ni ningún token, tampoco en los registros del servidor. Guardar los argumentos
ayudaría a depurar, pero duplicaría viajes privados.

- **Privacidad:** en «Qué datos se guardan», las conexiones, su actividad y las
  copias; en «Con quién se comparten», que tu asistente recibe lo que lea por
  decisión tuya y lo trata según sus condiciones; en «Cuánto tiempo», 30 días para
  la actividad y las copias, y 90 como máximo para una conexión.
- **Condiciones:** en «Tu cuenta», que respondes de lo que haga el asistente que
  conectas y que puedes desconectarlo; en «Qué no puedes subir», que los límites
  valen también para él.

### 9. Interruptor

`tripmap.mcp.enabled`, como el del registro: activo en desarrollo, **apagado en
`prod`** y encendido con `TRIPMAP_MCP_ENABLED=true`. Apagado, `/mcp`, `/oauth/*` y
los metadatos dan 404, y la web no ofrece conectar. Las conexiones se conservan y
se pueden seguir revocando. Se lee al arrancar: cambiarlo pide reiniciar, no
publicar otra versión. Se descartó un ajuste en la base, que sería una pieza más
para algo que se usará una vez.

### 10. Tablas y reparto

| Tabla | Qué guarda |
|---|---|
| `mcp_connection` | Cuenta, cliente, permisos, alta, último uso, caducidad, revocación |
| `mcp_token` | Hash, tipo, conexión, caducidad y rotación |
| `mcp_authorization` | Solicitud y hash del código; se purga al caducar |
| `mcp_activity` | Lo del punto 8 |
| `itinerary_backup` | Copia previa, versión, conexión y fecha |

Todas caen con la cuenta. Las tres primeras van en `identity`, la copia en `trips`
y la actividad en un módulo nuevo, `mcp`, que tiene las herramientas y usa los
demás solo por su paquete raíz.

| PR | Contenido | Tests de seguridad | `openapi.json` |
|---|---|---|---|
| 1 | Conexiones, tokens, interruptor, listar y revocar | Un JWT no entra en `/mcp` ni un token de MCP en `/api/v1`; reutilizar un refresh; contraseña, desactivar y borrar; revocar la conexión de otro da 404 | Sí |
| 2 | Metadatos, clientes, `authorize` y consentimiento | Dominio fuera de la lista, IP privada, redirección, documento grande o con otro `client_id`; URI casi igual; solicitud de otra cuenta, caducada o repetida | Sí |
| 3 | `token` y `revoke` | PKCE ausente, `plain` o erróneo; código repetido; `resource` distinto; código de otro cliente | No |
| 4 | `/mcp` en las dos generaciones, lectura, límites y actividad | Viaje ajeno, público incluido, 404; administrador sin poderes; `Origin`; 413 y 429; nada de textos en los registros | No |
| 5 | Crear, editar y buscar | `version` antigua o ausente; `visibility` colada al crear; viaje público sin `publish`; fotos conservadas | No |
| 6 | Copia previa y restaurar | Solo el dueño restaura; tope y purga | Sí |
| 7 | Publicar, compartir y borrar | Cada herramienta sin su permiso, por lista y por llamada; correo sin verificar | No |
| 8 | Web: consentimiento | Casillas sin marcar, cliente en `localhost`, sin sesión, error | No |
| 9 | Web: conexiones, actividad y copias; textos legales | Revocar pide confirmación | No |

Cada uno, por debajo de 600 líneas sin contar ficheros generados; si el 2 o el 4 se
pasan, se parten por clientes y por límites. En producción sigue apagado hasta
probarlo con Claude y ChatGPT de verdad.

## Lo que se ha mirado

Documentación consultada el 2026-12-31, además de la enlazada arriba:
[autorización](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization),
[transporte](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
y [versiones](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)
de MCP, y los documentos de cliente de
[Claude](https://claude.ai/oauth/mcp-oauth-client-metadata) y
[Claude Code](https://claude.ai/oauth/claude-code-client-metadata).

**Sin confirmar:**

- Qué versión del protocolo habla hoy ChatGPT y con qué planes deja añadir un
  servidor propio.
- Que los dos transportes del SDK convivan en la misma URL sin tocarlos. Lo permite
  [la especificación](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning),
  pero la documentación del SDK no trae ejemplo. Es lo primero del PR 4.
- Que el SDK declare soporte de Java 25: pide 17 o superior.

## Alternativas descartadas

- **`mcp-security`, de la comunidad de Spring AI.** Añade a Spring lo que le falta,
  pero [se declara en desarrollo](https://github.com/spring-ai-community/mcp-security),
  su versión para el Spring AI actual (0.2.0) no está en Maven Central y no admite
  tokens opacos.
- **Un proveedor de identidad externo o Keycloak.** Lo primero es un tercero y lo
  segundo no cabe en la instancia.
- **Una clave de API pegada a mano.** Más simple, pero acaba en ficheros y capturas,
  no caduca sola y no es lo que se decidió.
- **Exponer la API REST entera como herramientas.** Demasiadas, y cada endpoint nuevo
  quedaría abierto al asistente sin decidirlo.

## Consecuencias

- El código de OAuth es nuestro: si cambia la especificación, se actualiza a mano.
- Cada llamada consulta la base una vez más. A cambio, revocar es inmediato.
- Los límites en memoria valen con una sola instancia, como los demás.
- Un asistente fuera de la lista no se puede conectar hasta añadir su dominio.

## Decisiones de producto pendientes

El texto ya las da por buenas como se recomiendan; si cambian, se cambia aquí.

1. **Qué asistentes.** Recomendado: solo Claude y ChatGPT al principio.
2. **Editar lo que ya ven otros.** Recomendado: pide el permiso de publicar.
3. **Copia previa** (PR 6). Recomendado: sí; sin ella, un mal cambio no se deshace.
4. **Avisar por correo del cambio de condiciones.** Recomendado: no, porque solo
   afecta a quien conecta un asistente, y se le dice en el consentimiento.
