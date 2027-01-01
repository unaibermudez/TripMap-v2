# TripMap v2: plan de desarrollo

Plan paso a paso de la v2, escrito el 2026-12-11. La v1 (repo `TripMap`) se
queda como sitio estático y publicada; la v2 vive en este repo,
`TripMap-v2`. Este documento llegó aquí en el slice 0.1.

Decidido con el autor el 2026-12-11:

- **Backend:** Spring Boot con PostgreSQL y PostGIS.
- **Viajes "genéricos":** itinerarios plantilla que escribe el autor sin
  haberlos hecho, sin fotos propias, y que otras personas pueden duplicar como
  punto de partida.
- **Registro:** abierto a cualquiera, con cuotas por cuenta y límite de
  peticiones.
- **Acceso:** con email y contraseña o con Google, los dos desde M1
  (cambio del 2026-12-11; antes Google iba en los extras).
- **Despliegue:** AWS, en una instancia EC2 `t4g.small` (ARM Graviton, 2 GB)
  con la infraestructura en Terraform; fotos en S3 y copias en Backblaze B2,
  fuera de AWS (cambio del 2026-12-11; antes Oracle Cloud Always Free).

## 1. Objetivo

Convertir TripMap en una aplicación con cuentas, viajes guardados, editor,
compartición y un catálogo con dos categorías: los viajes hechos por el autor
y los itinerarios plantilla. **El peso está en el servidor, no en el editor.**

Fuera de alcance: todo lo social (seguidores, comentarios, feed), la edición
colaborativa en tiempo real, la app móvil, los pagos y un editor con arrastrar
y soltar. Si algo de esta lista parece necesario, el alcance se está
desviando.

## 2. Decisiones de arquitectura

Cada una marcada con (ADR) tiene su nota corta en `docs/adr/`, escrita en el
slice donde se aplica.

| Decisión | Elección | Motivo |
|---|---|---|
| Versión del stack | **Spring Boot 4.x** (la estable más reciente al empezar) y **Java 25 LTS** | La rama 3.5 se quedó sin soporte gratuito el 2026-06-30. Empezar hoy en 3.x es nacer obsoleto |
| Repositorio (ADR) | Monorepo `TripMap-v2`: `api/` (Maven), `web/` (Vite), `deploy/` (compose, Caddyfile, Terraform), `docs/` (plan y ADR) | Un mismo PR cambia el contrato y el cliente; una sola CI y un solo README |
| Estructura del backend | Monolito modular por funcionalidad: `identity`, `trips`, `sharing`, `catalog`, `media`, `ingest`, `routing`, `geocoding`, `jobs`, `platform`. Un test de Spring Modulith verifica las fronteras | Los microservicios no aportan nada con una persona y una instancia; las fronteras verificadas, sí |
| El itinerario se edita como documento (ADR) | `GET/PUT /api/v1/trips/{id}/itinerary` con `ETag`/`If-Match` sobre `@Version` (412 si la versión es vieja, 428 si falta). Metadatos, fotos y enlaces tienen sus propios endpoints | Las reglas de la v1 dependen del orden de todo el viaje: con un CRUD por parada, insertar una parada toca de 3 a 5 filas y deja estados intermedios inválidos. Con el documento, el servidor valida todo de una vez, como hace hoy `src/lib/loader.ts` de la v1 |
| Los tramos son la llegada de cada parada | La parada guarda `arrivalMode` y `arrivalVia`; la primera no tiene. Las paradas van anidadas en su capítulo | Tres reglas del loader (sin tramos duplicados, capítulos contiguos, un tramo por cada par de paradas seguidas) se cumplen por la forma de los datos y dejan de ser errores posibles en el editor |
| Fechas (ADR) | `trip.start_date` opcional; paradas con `day_start`/`day_end` relativos (día 1, 2...). Fecha real = `start_date + día - 1`; sin fecha se muestra «Día 3». Las fechas del capítulo se derivan de sus paradas | Un solo modelo para viajes hechos y plantillas. Duplicar una plantilla es copiar y elegir la fecha de inicio |
| Errores | ProblemDetail (RFC 9457) con un JSON Pointer por regla incumplida | El editor pinta cada error en su campo |
| Autorización | Una única `TripAccessPolicy`: **404** si no puedes leer el viaje (no revela que existe) y **403** si puedes leerlo pero no editarlo. Un test recorre todos los endpoints registrados y falla si alguno no tiene su caso | La autorización en cada endpoint queda comprobada por un test, no por disciplina |
| Sesión (ADR) | JWT de acceso RS256 de 15 min, emitido por la propia API y validado con el resource server de Spring Security, guardado solo en memoria. Refresh opaco con hash en BD, en cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`, rotado en cada uso y con detección de reutilización. Argon2id para las contraseñas | Estándar, sin proveedor externo, y el Bearer se prueba igual en Swagger que con curl |
| Acceso con Google (ADR) | OIDC con flujo de código y PKCE, hecho por el servidor con `spring-boot-starter-oauth2-client`. Al volver de Google, la API emite la misma sesión de arriba (cookie de refresh) y redirige a la SPA, que pide su JWT con `/auth/refresh`. La identidad se guarda en `user_identity` por `sub`, nunca por email. Si el email de Google viene verificado y ya existe una cuenta con contraseña, se vinculan; si no viene verificado, no se vincula nada | Un solo tipo de sesión para los dos accesos, así que el resto de la API no sabe cómo entró el usuario. El token de Google no llega al navegador ni se guarda |
| [Frontend (ADR)](adr/0009-frontend-spa.md) | **Se deja Astro**: SPA con Vite, React Router y Tailwind, servida por el propio jar de Spring. Spring inyecta las etiquetas OG en `index.html` para `/t/{slug}` y `/s/{token}`. MapLibre va en un chunk aparte, solo en el visor | Todas las páginas dependen de datos o de sesión, así que las islas ya no aportan, y la v1 ya era una sola isla de React que se copia tal cual. Mismo origen: sin CORS y la cookie Strict funciona |
| Contrato tipado | springdoc genera `api/openapi.json` en `mvn verify` y se versiona; `web/` genera los tipos con `openapi-typescript` y llama con `openapi-fetch`. La CI falla si el fichero no coincide | Una sola fuente de verdad del contrato |
| Validación en los dos lados | El servidor es la autoridad. Las reglas se describen en fixtures JSON compartidos (`contract-fixtures/`, válidos e inválidos) que pasan en JUnit y en Vitest | El Zod de la v1 sigue en el cliente para los formularios sin que las reglas diverjan |
| [Trabajos en segundo plano (ADR)](adr/0008-cola-de-trabajos.md) | Cola en una tabla `job` de Postgres con `FOR UPDATE SKIP LOCKED`, reintentos espaciados y estado `dead`, encolada en la misma transacción que el cambio que la origina | Correos, borrado de cuentas, procesado de fotos, clustering y rutas, sin meter un broker |
| Fotos | **S3** con el AWS SDK v2, en un bucket privado. Variantes webp generadas en el servidor; lo que se sirve no lleva EXIF, así que el GPS nunca se publica. En los tests, LocalStack o MinIO con Testcontainers | Servicio gestionado en la misma región que la instancia: sin disco que vigilar en la instancia y sin otro contenedor que mantener |
| Servicios externos | OSRM (rutas) y Nominatim (geocodificación) públicos, siempre a través de la cola: 1 petición por segundo, User-Agent propio y caché permanente. Si fallan, el tramo se dibuja con el spline de la v1 | Respeta sus políticas de uso. Plan B de rutas: OpenRouteService con clave gratuita |
| Despliegue (ADR) | AWS en una región UE: EC2 `t4g.small` (ARM Graviton, 2 GB, Ubuntu 24.04 arm64) con Docker Compose: Caddy (TLS), la app y PostGIS. Infraestructura en Terraform (`deploy/terraform/`). GitHub Actions entra en AWS por OIDC (sin claves guardadas), construye la imagen arm64 en runners `ubuntu-24.04-arm`, la sube a **ECR** y despliega con **SSM Run Command**: sin SSH ni puerto 22 abierto. Si falta RAM, `t4g.medium` | La infraestructura queda escrita en el repo y la instancia se reconstruye con `terraform apply` |
| PostGIS en ARM | Imagen propia multiarquitectura (`FROM postgres` con el paquete `postgis` de apt) en GHCR, usada también por Testcontainers | La imagen oficial `postgis/postgis` sigue publicándose solo para amd64, y la instancia es ARM |
| Copias | Cada noche, `pg_dump` y los objetos de S3 con restic a **Backblaze B2**, fuera de AWS, con aviso si la copia no llega y un ensayo de restauración con script | Las copias no pueden depender de la cuenta de AWS |

Arquitectura de despliegue, base del diagrama del README:

```
navegador ──HTTPS──▶ Caddy ──▶ app (Spring Boot: API /api/v1, SPA, OG)
   (EC2 t4g.small)               ├──▶ PostgreSQL + PostGIS
                                 ├──▶ S3 (fotos)                     [M5]
                                 └──▶ OSRM / Nominatim (cola, 1 req/s)
GitHub Actions ──OIDC──▶ ECR (imagen arm64) ──SSM──▶ EC2             [M0]
restic (cron) ──▶ Backblaze B2, fuera de AWS                         [M4]
```

## 3. Modelo de datos

Parte del modelo Zod de la v1 (`src/lib/schema.ts`) y conserva sus campos:
`country`, `subtitle`, `color`, `focus`, `width`/`height`, `via` y el id
legible de la parada, que sigue sirviendo para `?stop=`. Lo nuevo: `kind`,
`start_date` y los días relativos; el tramo pasa a ser la llegada de la
parada, y su geometría calculada vive en una tabla aparte.

| Tabla | Campos principales |
|---|---|
| `app_user` | id (UUID), email único, password_hash (nulo si solo entra con Google), role (`USER`, `ADMIN`), email_verified_at, disabled_at, created_at |
| `user_identity` | id, user_id, provider (`GOOGLE`), subject (el `sub` de Google), email en el momento del alta, created_at; único por (provider, subject) |
| `refresh_token` | id, user_id, token_hash, family_id, expires_at, revoked_at, replaced_by |
| `trip` | id, owner_id, slug único, title, description, kind (`JOURNEY`, `TEMPLATE`), start_date (nula en plantillas), visibility (`PRIVATE`, `LINK`, `PUBLIC`), featured, cover_photo_id, source_trip_id, version, created_at, updated_at |
| `chapter` | id, trip_id, position, title, subtitle, color |
| `stop` | id (UUID creado en el cliente), trip_id, chapter_id, position, slug (para `?stop=`), name, title, country, point `geography(Point,4326)`, day_start, day_end, body (Markdown), arrival_mode, arrival_via |
| `route_segment` | stop_id (el tramo que llega a esa parada), geometry `geography(LineString)`, distance_m, duration_s, source (`SPLINE`, `ARC`, `OSRM`), input_hash, computed_at |
| `photo` | id, stop_id, object_key, caption, position, width, height, focus, taken_at, exif_point (privado, solo para M6), bytes |
| `share_link` | id, trip_id, token_hash, expires_at, revoked_at, created_at |
| `job` | id, type, payload jsonb, status, attempts, run_after, locked_at, last_error |
| `user_quota` | user_id, trips, photos, bytes, con límites configurables y control atómico (`UPDATE ... WHERE used + n <= limit`) |

`featured` solo lo marca un administrador. El catálogo cruza `featured` con
`kind`: los viajes hechos (`JOURNEY`) y los itinerarios (`TEMPLATE`).

## 4. API

Prefijo `/api/v1`; OpenAPI navegable en `/swagger-ui`.

| Grupo | Endpoints | Hito |
|---|---|---|
| Público | `GET /public/catalog`, `GET /public/trips/{slug}`, `GET /public/trips/{slug}/geometry` (GeoJSON con ETag), `GET /public/shared/{token}` | M0, M3 |
| Auth | `POST /auth/register`, `/login`, `/refresh`, `/logout`; `GET /oauth2/authorization/google` y su callback (los gestiona Spring Security); después, `/verify-email` y `/password-reset` | M1, M4 |
| Mis viajes | `GET/POST /trips`, `GET/PATCH/DELETE /trips/{id}`, `GET/PUT /trips/{id}/itinerary`, `POST /trips/{id}/duplicate`, `GET/POST/DELETE /trips/{id}/share-links` | M1, M3 |
| Geocodificación | `GET /geocode?q=` (proxy de Nominatim con caché) | M2 |
| Cuenta | `GET /me/export`, `DELETE /me` | M4 |
| Fotos | `POST /stops/{id}/photos` (multipart en streaming), `PATCH/DELETE /photos/{id}` | M5 |
| Importación | `POST /trips/{id}/imports`, `GET /imports/{id}`, aceptar o descartar propuestas | M6 |

## 5. Hitos y slices

Una sesión son de 1,5 a 2 horas, unas dos por semana. **Cada hito termina
desplegado.** El orden se aparta de la primera versión de la spec en cinco
puntos:

1. **Un M0 nuevo, el esqueleto andante.** En el orden original no había nada
   visible hasta el tercer hito, unas 20 sesiones después.
2. Cada hito trae su API, una interfaz mínima y el despliegue, en vez de
   "toda la API y luego todo el frontend".
3. El editor va antes que la compartición: crear viajes desde la interfaz es
   lo que pide la v2.
4. Duplicar una plantilla pasa de los extras al MVP, porque es la razón de ser
   de los itinerarios.
5. Un hito «Apertura» antes de abrir el registro: correo, RGPD,
   administración y copias. Hasta entonces el registro está cerrado con un
   flag.

**El MVP público (v2.0.0) llega al cerrar M4**, en unas 35 sesiones. Ahí toca
el post del blog; M6 da para el post de actualización.

### M0. Esqueleto andante (7 sesiones)

- **0.1** Repo `TripMap-v2`: estructura, `CLAUDE.md`, este plan como
  `docs/PLAN.md`, Spring Boot con actuator y CI con `mvn verify`.
- **0.2** Imagen PostGIS multiarquitectura en GHCR; Testcontainers con
  `@ServiceConnection`; primer changelog de Liquibase con el modelo del viaje.
- **0.3** Islandia: un script convierte `src/data` de la v1 (validado con su
  loader) en un documento del itinerario, y las rutas de OSRM en LINESTRING;
  carga idempotente; `GET /public/trips/{slug}` y `/geometry`.
- **0.4** `web/`: Vite con React Router y Tailwind; copiar los componentes y
  `src/lib` de la v1 con sus tests. Store por viaje en un contexto (sustituye
  al singleton de `src/lib/tripStore.ts`), geometrías por parámetro en
  `route.ts`, `withBase` acepta URLs absolutas y las fechas pasan a día
  relativo.
- **0.5** El visor lee la API con los tipos generados; Spring sirve la SPA y
  las OG; el e2e de Playwright pasa con la API simulada.
- **0.6** Infraestructura en Terraform (`deploy/terraform/`): EC2
  `t4g.small`, grupo de seguridad solo con 80 y 443, IP elástica, ECR, rol de
  la instancia para SSM y rol de GitHub Actions por OIDC; alerta de
  presupuesto; dominio, Caddy con TLS y compose de producción.
- **0.7** Despliegue continuo: imagen arm64 subida a ECR y desplegada con SSM
  Run Command, con healthcheck; `pg_dump` nocturno en la propia instancia.

*Hecho cuando* `https://<dominio>/t/islandia-2026` muestra el visor de la v1
servido por Spring y PostGIS, y un push a `main` despliega solo.

### M1. Cuentas y API del itinerario (9)

- **1.1** Usuarios, registro y login: Argon2id y JWT RS256.
- **1.2** Refresh con rotación, detección de reutilización y logout; flag de
  registro.
- **1.3** Acceso con Google: cliente OAuth en Google Cloud, `user_identity`,
  alta o vinculación por email verificado y la misma cookie de refresh. Tests
  con un proveedor OIDC simulado (WireMock), sin llamar a Google. El flag de
  registro también cierra el alta con Google.
- **1.4** Límite de peticiones con Bucket4j en auth; cuotas por cuenta.
- **1.5** CRUD de viajes y `TripAccessPolicy`.
- **1.6** `GET/PUT` del itinerario con `If-Match`, aplicando los cambios por
  ids estables.
- **1.7** `ItineraryValidator`: las reglas de `loader.ts` en Java, con
  ProblemDetail; los casos de `loader.test.ts` pasan a `contract-fixtures/`.
- **1.8** Test que recorre todos los endpoints y falla si alguno no tiene
  caso de autorización; tests de cuotas.
- **1.9** Web: login, registro, botón «Entrar con Google», sesión silenciosa
  (una sola renovación a la vez) y «Mis viajes».

*Hecho cuando* un usuario entra con Google y otro con contraseña, uno crea un
viaje con paradas, otro recibe 404 al leerlo y 403 al editar uno que solo
puede ver, un PUT con versión vieja da 412, y todo está desplegado.

### M2. Editor mínimo (7)

- **2.1** Lógica del editor como funciones puras con tests: añadir, borrar y
  mover paradas, cambiarlas de capítulo.
- **2.2** Formularios del viaje y de los capítulos.
- **2.3** Paradas: añadir, borrar, subir y bajar, modo de llegada y texto en
  Markdown.
- **2.4** Coordenadas con un clic en el mapa o buscando por nombre
  (`/geocode`).
- **2.5** Guardar, resolver el 412 y pintar los errores del servidor en su
  campo.
- **2.6** E2E del flujo completo con Playwright.
- **2.7** Margen. Vista previa en vivo solo si sale gratis: exige que
  `MapView` actualice sus fuentes con `setData` en vez de rehacer el mapa.

*Hecho cuando* se crea un viaje de 10 paradas en 3 capítulos sin tocar JSON y
se ve en el visor.

### M3. Compartición y catálogo (6)

- **3.1** Visibilidad y lectura pública con límite de peticiones.
- **3.2** Enlaces: token aleatorio guardado con hash, caducidad y revocación.
- **3.3** Catálogo: `featured` por `kind`. Portada con «Viajes hechos» e
  «Itinerarios».
- **3.4** Primera plantilla real; el visor muestra «Día N».
- **3.5** Duplicar una plantilla eligiendo la fecha de inicio
  (`source_trip_id`).
- **3.6** Vista previa al compartir (OG) para `/t/{slug}` y `/s/{token}`.

*Hecho cuando* un viaje por enlace se ve sin cuenta, al revocar el enlace deja
de verse en la misma petición, y alguien duplica una plantilla y la tiene con
fechas.

### M4. Apertura: cierre del MVP (6)

- **4.1** Cola de trabajos con tests de concurrencia.
- **4.2** Correo transaccional: verificación de email y recuperación de
  contraseña. Hay que verificar el email para publicar o subir fotos; las
  cuentas de Google llegan ya verificadas.
- **4.3** RGPD: borrado de cuenta en segundo plano, exportación en JSON,
  política de privacidad y ninguna cookie de seguimiento.
- **4.4** Administración mínima: desactivar cuentas y despublicar viajes.
- **4.5** Copias en Backblaze B2, fuera de AWS, con restic y ensayo de
  restauración.
- **4.6** README con el diagrama y los porqués, ADR al día y cobertura en CI
  (JaCoCo con umbral del 80 %, Vitest sin umbral). Sin SonarQube, decidido el
  2026-12-17: es de pago con repo privado. Se abre el registro.

*Hecho cuando* una persona desconocida se registra, crea un viaje, lo
comparte y otra lo ve, y se ha probado una restauración.

### M5. Fotos (6)

- **5.1** Bucket S3 en Terraform; LocalStack o MinIO solo en los tests, con
  Testcontainers.
- **5.2** Subida en streaming, comprobando el tipo real y el tamaño, con
  cuota de almacenamiento.
- **5.3** Trabajo de procesado: variantes webp (miniatura incluida), EXIF a
  columnas y fichero servido sin metadatos.
- **5.4** URLs firmadas con la caducidad redondeada al día, para que el
  navegador cachee.
- **5.5** Fotos en el editor: orden, pie y `focus`.
- **5.6** Migrar las 45 fotos de Islandia a S3.

*Hecho cuando* se suben 20 fotos y se ven en el visor, sin GPS en los
ficheros ni en los endpoints públicos.

### M6. De fotos a paradas (6)

El diferencial del proyecto: al subir un lote de fotos, proponer las paradas.

- **6.1** Fixture de referencia: un CSV con latitud, longitud y hora de las
  fotos originales de Islandia.
- **6.2** `ST_ClusterDBSCAN` en una proyección métrica y cortes por huecos de
  tiempo con funciones de ventana.
- **6.3** Geocodificación inversa con caché, a 1 petición por segundo.
- **6.4** API de propuestas: aceptar, corregir o descartar, aplicadas con
  `If-Match`.
- **6.5** Interfaz de revisión.
- **6.6** Calibración y la métrica en el README.

*Hecho cuando* el viaje de Islandia se genera casi entero desde la carpeta de
fotos, con el porcentaje de paradas acertadas medido.

### M7. Rutas en el servidor (4)

- **7.1** Cliente de OSRM a través de la cola, con caché persistente y cuota
  diaria.
- **7.2** Un trabajo por cada tramo en coche o autobús que cambie; el JSON de
  1,3 MB sale del bundle.
- **7.3** Sugerir el orden de las paradas (vecino más cercano y 2-opt, en
  Java).
- **7.4** Distancia, duración y orden sugerido en la interfaz.

*Hecho cuando* un tramo nuevo en coche tiene su ruta real en menos de un
minuto, y si OSRM falla se dibuja el spline.

### M8. Extras, solo si sobra tiempo (unas 4)

Exportar a GeoJSON y GPX, importar GPX e interfaz en castellano e inglés.
(El acceso con Google pasó a M1 el 2026-12-11.)

### M9. Rediseño Basalto 2

Rediseño completo de la web a partir de la maqueta aprobada por Unai el
2026-12-18 (evoluciona el tema oscuro actual). Sistema y reglas en
[docs/rediseno-basalto-2.md](rediseno-basalto-2.md).

- **9.1** Fundamentos (tokens, Button, campos).
- **9.2** Cabecera nueva (navegación Explorar/Mis viajes con `aria-current`, «Nuevo viaje», menú de avatar con Mis viajes, Mi cuenta, Administración y Salir; anónimo: Entrar y Crear cuenta; móvil sin desbordar; en el editor la misma barra lleva ruta, estado y Ver/Compartir/Guardar; altura 56 px intacta).
- **9.3** Diálogo común sobre `<dialog>` y estados (404, error, carga con esqueleto, avisos con `role="status"`, todo con cabecera).
- **9.4** Mis viajes (filas con miniatura, menú de fila, vacío con CTA y plantillas, diálogo de nuevo viaje con Viaje/Itinerario y visibilidad en radios).
- **9.5** Acceso (columna de 400 px con mapa al lado), cuenta y administración con tablas.
- **9.6** Portada (hero con el mapa) y visor (placas, barra de controles, raíl, tarjeta con «Siguiente» en el color del capítulo).
- **9.7** Editor (sin cabecera propia, panel en esquema con capítulos plegables, primera parada sin «Llegada en», móvil con pestañas Lista/Mapa).
- **9.8** Interfaz de 6.5 sobre el sistema nuevo.

### M10. Pulido del rediseño

Lo que quedó «PARA DECIDIR» en la bitácora de M9, decidido por Unai el
2026-12-21.

- **10.1** Textos: «Itinerario» en vez de «Plantilla» en todo lo que lee el usuario y los textos nuevos de la maqueta.
- **10.2** Un solo «Guardar» en el editor (fusiona «Guardar datos del viaje»).
- **10.3** Propuestas de paradas completas (10.3a hecha el 2026-12-21: aceptar las N, descartar todas y país al corregir; 10.3b hecha el 2026-12-21: capa del mapa con círculos discontinuos `#8ecbff` arrastrables).
- **10.4** (10.4a hecha el 2026-12-21: filtros de la portada; 10.4b hecha el 2026-12-21: visor; las miniaturas de 44×30 se aplicaron en un commit de arreglo, solo en la tira de fotos del panel en escritorio) Portada con filtros Todos/Viajes hechos/Itinerarios y visor como la maqueta (raíl de 92 px, «Vista general» en la placa, miniaturas de 44×30, pie «← → para moverte»).
- **10.5** (10.5a hecha el 2026-12-21: API; 10.5b hecha el 2026-12-21: web) Mis viajes completo: la API con portada/mapa, días y capítulos; filtros, recuento y «Para empezar» con itinerarios del catálogo.
- **10.6** (hecha el 2026-12-21) Restablecer la contraseña inicia sesión, como dice «Guardar y entrar».
- **10.7** (hecha el 2026-12-21) Correos y textos de la API con «correo» e «itinerario».

### M11. Visor en móvil

El visor por debajo de 768 px se acerca a Google Maps para que sea más fácil de
usar con una mano. Decidido por Unai el 2026-12-28 sobre una maqueta: tarjetas que
se deslizan, interfaz oscura (Basalto 2) y satélite por defecto. **El escritorio no
cambia** en ningún slice. Todo sale del store y de `web/src/lib/layout.ts`, como
hasta ahora; sin librerías nuevas.

- **11.1** Tarjetas y hoja. Con una parada activa, abajo hay un carrusel con *scroll snap*, una tarjeta por parada (foto, día, «n de N», nombre, título y llegada). Deslizar cambia de parada; tocar la activa abre la hoja y tocar otra va a ella. La hoja tiene media altura y completa, con foto, relato y «Anterior»/«Siguiente»; cerrarla vuelve a las tarjetas. Los controles del mapa son botones redondos de 48 px abajo a la derecha, encima de las tarjetas o de la hoja. La cámara encuadra la parada con sus vecinas en vez de usar un zoom fijo. Solo se montan las fotos cercanas. Con teclado o lector de pantalla se puede ir a la anterior y a la siguiente sin deslizar, y se respeta `prefers-reduced-motion`.
- **11.2** Buscador, días y portada. La cabecera del sitio, la placa del título y el raíl de capítulos se sustituyen en el visor móvil por un buscador flotante (con el menú y la cuenta dentro) y una fila de días con paradas. El buscador abre a pantalla completa la lista de paradas por día y filtra sin tildes por nombre y título. La portada y la vista general son la misma hoja, con título, resumen, «Empezar el viaje», «Duplicar» o «Editar», descripción y paradas por día.
- **11.3** Mapa y repaso. En móvil, paradas numeradas y ruta en el color de su capítulo; repaso de contraste, textos, zonas táctiles (44 px), móviles pequeños y apaisado, y viajes largos.

### M12. Escritorio alineado con el móvil, portada y «Copiar y editar»

Elegido por Unai el 2026-12-28 sobre maquetas: en escritorio, panel a la izquierda
como el de Google Maps con las piezas del visor móvil (dirección A); en la portada,
el mapa con la ruta del viaje elegido (portada 1); y «Duplicar» pasa a llamarse
«Copiar y editar». Lo que flota sobre un mapa o vive en el visor es píldora o
círculo; formularios y páginas siguen con radio de 4 px. El visor móvil no cambia,
salvo el texto de ese botón. Sin librerías nuevas. Cada slice se despliega solo, así
que tiene que quedar presentable por sí mismo.

- **12.1** Mapa en escritorio: tope de zoom de la vista general como en móvil, ruta entera en color y paradas numeradas; el clic elige la parada más cercana y al pasar el ratón sale su nombre.
- **12.2** Piezas comunes, sin cambio visual: `StopDetail`, `TripOverview`, `SearchResults` y `DayChips` salen de los componentes del móvil.
- **12.3** Panel izquierdo (408 px, 360 por debajo de 1140): portada y vista general en una sola vista, y la parada con foto y relato que se desplazan juntos. Sustituye a la tarjeta, la portada y la ficha del título.
- **12.4** Chips de día sobre el mapa, con flechas para el ratón, y fuera la cabecera del sitio, el raíl de capítulos y la leyenda. Se borra el código que queda sin uso.
- **12.5** Buscador en el panel, con `/` para enfocarlo; controles redondos abajo a la derecha, zoom y panel plegable con la tarjeta del móvil.
- **12.6** «Copiar y editar»: nombre y texto de apoyo; al terminar se abre la copia; al volver del login se recupera la intención; sin cuenta se ven las fechas y, si el registro está cerrado, se dice antes de pedir nada.
- **12.7** Portada: miniaturas en vez de fotos grandes, y el mapa del viaje elegido con la lista (escritorio) o tarjetas (móvil), sin MapLibre.
- **12.8** El catálogo manda un trazado simplificado de cada viaje, para que la portada dibuje las carreteras.

### M13 · Fotos rápidas, foto en grande y mejoras pequeñas

Aprobado por Unai el 2026-12-28 a partir de los estudios. Se conservan las
decisiones de M11 y M12, sin librerías nuevas y con 0 € de coste. Cada slice se
despliega solo.

- **13.1** Fallos: «Mis viajes» legible en móvil, y «atrás» cierra primero la foto y después la hoja, sin cambiar de parada. Cambiar de parada con la hoja abierta no añade entradas al historial.
- **13.2** Fotos al instante: la miniatura mientras llega la grande, la siguiente precargada cuando la actual ha terminado (no con ahorro de datos ni en 2g; en 3g sí), aviso de error con «Reintentar» y caché de un año para `/assets`.
- **13.3** Variantes de 800 y 1200 px en JPEG progresivo con `srcset`. El relleno recorre las fotos de los viajes, también las de las semillas; mientras falte una variante se sirve la grande sin `immutable`, y el borrado se lleva las nuevas.
- **13.4** Foto en grande en móvil, según la maqueta: a sangre, deslizar, pellizcar, doble toque, arrastrar para cerrar y «Siguiente parada» en la última foto. En la hoja, toda la foto es el botón.
- **13.5** Hoja del móvil: encaje con la velocidad del gesto, transición, arrastre desde el relato y foto que se desliza. «Cómo llegar» abre Google Maps en la parada, en móvil y en escritorio.
- **13.6** Un solo botón redondo en el mapa del móvil, el de capas: «Viaje» hace de vista general también al volver a tocarlo, y «Centrar» sale solo si se ha movido el mapa. El escritorio conserva los suyos.
- **13.7** Fecha real en tarjetas y hoja cuando el viaje la tiene, kilómetros por día, «Seguir en…» guardado solo en el navegador y aviso de sin conexión.
- **13.8** Compartir una parada, con su nombre y su foto en la vista previa del enlace. En los enlaces secretos (`/s/…`) no hay botón de compartir y la vista previa no cambia.

### M14 · Arreglos tras probarlo en el móvil

Aprobado por Unai el 2026-12-29.

- **14.1** Los toques cuentan justo después de deslizar tarjetas, y la web se puede añadir a la pantalla de inicio como aplicación, sin service worker.
- **14.2** Los diálogos no se desplazan en horizontal en el iPhone.
- **14.3** «Cómo llegar» pasa a «Abrir en Maps», que enseña la parada sin calcular la ruta.

### M15 · Mapa del mundo, autores y perfiles

Decidido por Unai el 2026-12-29 sobre la
[maqueta](https://claude.ai/artifact/7Zc3jZMRPU4uNa8EZA9h8X), sección a sección.
Sustituye a la portada de M12. Los slices de la API van en serie, porque cada
uno regenera `openapi.json`. **El registro no se abre hasta tener 15.1 y 15.4.**

**La fluidez es un requisito.** Los viajes se pintan como capa de símbolos
agrupada dentro de MapLibre, nunca como HTML encima, y las imágenes se
decodifican fuera del hilo principal. Se mide antes y después: fotogramas al
mover y al hacer zoom con la CPU limitada, y peso de la portada contra los
0,87 MB de escritorio y 0,55 MB de móvil de hoy. MapLibre se carga después del
texto y los controles; si WebGL falla, se abre el listado.

- **15.1 API, usuarios.** `username` único sin distinguir mayúsculas (de 3 a 20: minúsculas, números y guiones) y `display_name`, obligatorios al registrarse. Quien ya tiene cuenta o entra con Google los elige al entrar. Nombres reservados. Se puede cambiar el usuario, y el antiguo queda reservado. Nunca se deduce del correo ni se expone este. El autor de las semillas pasa a ser TripMap, `@tripmap`.
- **15.2 API, catálogo y perfil.** Todos los viajes públicos de cuentas activas en una lista paginada, con tipo, autor y un punto representativo. `GET /api/v1/public/users/{username}`: nombre, viajes, países, días, paradas, destacados y viajes públicos; 404 si no existe o está desactivada. Cada persona elige hasta dos destacados entre sus viajes públicos. Autor en la vista pública de un viaje, no en `/s/…`.
- **15.3 API, copiar viajes hechos.** Copia ruta, capítulos, paradas y días, sin fotos ni relato. Los itinerarios se copian como hasta ahora.
- **15.4 Web, @usuario y perfil propio.** Registro, primera entrada con Google y «Editar perfil», con nombre, usuario y destacados. Privacidad y condiciones, al día: nombre, usuario y perfil son públicos.
- **15.5 Web, portada.** Mapa del mundo con foto y título por viaje, plano por defecto y un icono para pasar a globo. Los viajes muy juntos se agrupan con hasta tres fotos, y al pulsar el mapa se acerca. En escritorio un clic abre el viaje; en móvil sale antes su tarjeta. Cambio entre mapa y listado, arriba en escritorio y abajo en móvil; abre en mapa y recuerda la última vista.
- **15.6 Web, listado y autores.** Tarjetas con viajes e itinerarios juntos, con etiqueta y filtro, y la foto en 2:1 en móvil. El autor sale en la tarjeta y, al abrir el viaje, junto al título. «Copiar y editar» explica en una frase que las fotos y el relato se quedan en el original.
- **15.7 Web, perfil en `/u/:username`.** Mapa fijo de sus viajes, estadísticas, destacados (si no hay, no sale el apartado) y todos los viajes. «Editar perfil» solo lo ve su dueño.
- **15.8 Datos de producción.** Islandia pasa a la cuenta de Unai cuando elija su usuario, enseñándole antes el SQL y con su visto bueno.

### M16 · Editor simple y un solo concepto, «viaje»

Los hitos M16 a M22 los decidió Unai el 2026-12-30 y van en este orden. TripMap
sirve para **contar un viaje sobre el mapa**, y es para quien lo hizo. Si el
producto y lucir el backend chocan, gana el producto. La portada no se toca.
La referencia del editor es la pestaña «Crear viaje» de la
[maqueta](https://claude.ai/artifact/8aBWcHMrZDDpSbyFTjscK7).

- **16.1 Un solo concepto.** Fuera «itinerario», el tipo y su filtro, en la API y en la web. Los viajes de `@tripmap` llevan el distintivo «Idea de viaje», que sale del autor. Decidir qué copia «Copiar y editar», que hoy depende del tipo, y pasarlo a un menú.
- **16.2 Editor.** Título editable, paradas por día y una sola abierta con foto, «Qué pasó aquí», día y «Más opciones». Buscador siempre a mano: elegir un lugar crea la parada. Quitar una parada se puede deshacer. Los capítulos son opcionales y no se piden; Islandia conserva los suyos.
- **16.3 Guardado automático.** Sin botón. Lo incompleto no bloquea el resto y se señala. Se conserva el aviso de conflicto de `If-Match`, y los kilómetros se actualizan al guardar.
- **16.4 Alta.** «Nuevo viaje» abre el editor vacío y privado, sin preguntas. No deja viajes vacíos olvidados en «Mis viajes».
- **16.5 Propuestas desde fotos.** En un menú del editor. Se aceptan con el viaje vacío y con cambios pendientes.
- **16.6 Compartir.** «Copiar enlace» como única acción a la vista; visibilidad, caducidad y revocar, en «Opciones».

Se piensa primero para el ordenador; en el móvil tiene que funcionar. Voz cercana
y con curiosidad, de tú, sin chistes ni exclamaciones.

### M17 · Lo privado es privado

- **17.1** La foto de un viaje privado no se sirve sin permiso, tampoco con su dirección exacta, y revocar un enlace la retira. Medir que no empeora la carga de las públicas.

### M18 · Abrir el registro

- **18.1** Con M16 y M17 desplegados. Probar antes que `/admin` retira un viaje y desactiva una cuenta. Abrirlo toca producción: se confirma con Unai. La prueba con dos personas no lo bloquea.

### M19 · MCP: crear viajes desde un agente de IA

- **19.1 Papelera.** Un viaje borrado se recupera durante 30 días, también desde la web. Borrar la cuenta sigue borrándolo todo.
- **19.2 Servidor MCP.** Cualquiera con cuenta conecta su asistente con OAuth y elige si puede publicar y borrar. Lee, crea, edita, comparte y borra sus viajes, siempre a través de `TripAccessPolicy`. Con límite de uso y revocable desde la cuenta. Lo creado así no lleva distintivo. Pide una ADR.

### M20 · Cuaderno de viaje

- **20.1** Maqueta: base oscura más cálida y uno o dos detalles sutiles de cuaderno. Elige Unai.
- **20.2** El mapa manda entre paradas y la foto al llegar. Cada parada tiene una foto principal grande.
- **20.3** Final con el trazado entero dibujándose, la última foto y dos salidas: compartirlo o contar el tuyo.
- **20.4** «Cómo está hecho», enlace discreto en el pie.

### M21 · El pase

- **21.1** Solo maqueta, con Islandia: el viaje se reproduce solo en unos tres minutos. Se programa si convence a Unai.

### M22 · Correo de aniversario

- **22.1** Voluntario, uno al año por viaje, con baja en un clic.

### Esfuerzo

| M0 | M1 | M2 | M3 | M4 (MVP) | M5 | M6 | M7 | M8 |
|---|---|---|---|---|---|---|---|---|
| 7 | 9 | 7 | 6 | 6 | 6 | 6 | 4 | 4 |

Unas 35 sesiones hasta el MVP (unos 4 meses a dos sesiones por semana) y unas
55 en total. Si un hito se pasa de su cifra, se recortan funciones; el hito
no se alarga.

## 6. Riesgos

| Riesgo | Mitigación |
|---|---|
| Perder el impulso en un proyecto largo | M0 desplegado en 7 sesiones, cada hito termina desplegado, `docs/PLAN.md` dice cuál es el siguiente slice tras cada `/clear`, y dos hitos con post (MVP y M6) |
| Cambiar de proveedor de nube | Todo en Terraform, así que mudarse es reescribir `deploy/`, no la app |
| Coste inesperado en AWS | Alerta de presupuesto, sin NAT Gateway ni balanceador (Caddy hace de proxy), recursos etiquetados con el proyecto |
| RAM justa: 2 GB para la JVM, PostGIS y Caddy | Límites de memoria en compose y en la JVM, swap en la instancia; si no basta, `t4g.medium` cambiando una variable de Terraform |
| Imágenes sin arm64 | PostGIS propia; antes de adoptar cualquier imagen, comprobar que publica arm64 |
| Políticas de OSRM y Nominatim | Cola a 1 petición por segundo, caché permanente, cuota por usuario, spline como alternativa y OpenRouteService como plan B |
| Abuso con el registro abierto | Verificación de email, cuotas atómicas, flag para cerrar el registro y desactivación de cuentas; Cloudflare Turnstile si hiciera falta |
| Vincular por email una cuenta ajena con Google | Solo se vincula si Google marca el email como verificado; la identidad se busca por `sub`, no por email |
| RGPD | Solo email, hash de contraseña y el `sub` de Google, región UE, borrado y exportación de datos, GPS fuera de todo lo publicado y proveedores listados en la política de privacidad |
| iOS quita el GPS al subir fotos desde el móvil | La importación de fotos a paradas se plantea desde el ordenador |
| El editor se come el tiempo | Tope de 7 sesiones y nada de arrastrar y soltar |

## 7. Decisiones pendientes

Se deciden en su momento; todas cuestan dinero o crean cuentas.

| Decisión | Cuándo | Recomendación |
|---|---|---|
| Dominio | Antes de 0.6 | Comprar uno propio y usar un subdominio para TripMap: resuelve también el dominio pendiente de la v1 y del portfolio. Alternativa gratis: un subdominio de DuckDNS |
| Región de AWS y umbral de la alerta de presupuesto | 0.6 | Una región UE; la alerta, por debajo del gasto esperado |
| Cliente OAuth de Google | 1.3 | Proyecto propio en Google Cloud (gratis), pantalla de consentimiento solo con `openid email profile`, que no necesita verificación de Google. Redirect en `localhost` para desarrollo y en el dominio de producción |
| Proveedor de correo | Aplazado (2026-12-17) hasta tener dominio propio | Resend por SMTP, plan gratuito, con SPF y DKIM en el dominio (2026-12-28; antes, Brevo, que reescribía los enlaces). DuckDNS no permite SPF ni DKIM. Mientras, 4.2 usa envío simulado |
| Cuenta de Backblaze B2 | 4.5 | Plan gratuito. El destino de las copias ya está decidido (2026-12-11) |
| Plan B de rutas | M7 | OpenRouteService con clave gratuita, solo si OSRM no basta |

## 8. Ideas de `docs/TODO.md` que no entran

Ese fichero de la v1 tenía un bloque de ideas para una v2, nunca aprobado. Lo
que entra está en este plan; esto es lo que se descarta y por qué:

- **Modo invitado con `localStorage`:** obliga a migrar borradores al
  registrarse y no aporta nada al backend.
- **Editor de bloques de texto e imagen:** el cuerpo sigue en Markdown, como
  en la v1, y las fotos van por parada.
- **Proveedor de autenticación gestionado (Clerk, Auth0, Supabase):**
  construir la autenticación es parte de lo que la v2 quiere demostrar.
- **Rutas famosas con fotos genéricas:** las sustituyen las plantillas, que
  no llevan fotos.

## 9. Cómo se trabaja

- Un slice por sesión y `/clear` entre slices, como en la v1. Al terminar:
  `./mvnw verify` en `api/` y `npm run typecheck && npm run test` en `web/`;
  resumir y parar.
- Una rama por hito y PR a `main`. Commits en castellano con Conventional
  Commits, como en la v1, y solo cuando el autor los pida.
- La bitácora de abajo marca cada slice hecho con su fecha y apunta las
  desviaciones, como la de `docs/rediseno-basalto.md` en la v1.
- Una ADR por cada decisión marcada (ADR), en el slice donde se aplica.

## 10. Bitácora

- **0.1** (2026-12-11) Estructura del monorepo, `CLAUDE.md`, este plan,
  Spring Boot 4.2.0 con actuator y Spring Modulith 2.2.0, CI y ADR 0001.
- **0.2** (2026-12-11) Imagen `docker/postgis` (PostgreSQL 18 y PostGIS 3.7)
  con su workflow de publicación en GHCR para amd64 y arm64; Testcontainers
  2.0.5 con `@ServiceConnection`; changelog `0.2-trip-model.sql` con
  `app_user`, `trip`, `chapter`, `stop` y `route_segment` y el autor sembrado
  (`00000000-0000-0000-0000-000000000001`); entidades en `trips` e
  `identity` con `ddl-auto: validate`; ADR 0002. Desviaciones:
  - PostGIS 3.7 y no 3.6: apt.postgresql.org solo conserva la última versión
    menor.
  - **Pendiente:** los tests usan `postgis/postgis:18-3.7` (solo amd64)
    hasta que se publique la imagen de GHCR. Cuando esté, el defecto de
    `TestcontainersConfiguration` pasa a
    `ghcr.io/unaibermudez/tripmap-postgis:latest`. Mientras, se puede
    probar con `TRIPMAP_POSTGIS_IMAGE` (propiedad de sistema o variable de
    entorno).
  - `arrival_via` es `geography(MultiPoint,4326)`, en orden.
  - `trip.owner_id` es FK a `app_user` con borrado en cascada (pensado para
    el borrado de cuenta de 4.3); en Java, `Trip` guarda solo el UUID para
    que `trips` no dependa de `identity`.
  - `stop` tiene una FK compuesta `(chapter_id, trip_id)` para que la parada
    y su capítulo sean del mismo viaje, y los UNIQUE de posición y de slug
    son diferibles para poder reordenar en una transacción (slice 1.6).
  - El email es único con un índice sobre `lower(email)`, sin `citext`.
  - `./mvnw spring-boot:run` ya necesita una base de datos;
    `./mvnw spring-boot:test-run` arranca la API con PostGIS en un
    contenedor.
- **0.3** (2026-12-11) Islandia servida por la API. DTO del itinerario
  (`ItineraryDocument`: capítulos con paradas anidadas, `[lng, lat]`);
  `web/scripts/export-islandia.ts` (`npm run export:islandia`, con `tsx`)
  valida el fixture con el loader y escribe
  `api/src/main/resources/seed/islandia-2026.json`; `IslandiaSeeder`
  (`tripmap.seed.islandia`, true por defecto y en el compose) inserta el viaje
  si su slug no existe, con 30 paradas, 6 capítulos y 29 tramos OSRM;
  `GET /api/v1/public/trips/{slug}` y `/geometry` (GeoJSON con ETag débil y
  304). Desviaciones:
  - Changelog `0.3-stop-photos.sql`: columna `photos jsonb` en `stop`,
    temporal hasta la tabla `photo` de M5.
  - Los ids de parada son UUID v5 del slug (`islandia-2026/<slug>`), y el
    documento lleva además el `slug` que el cliente usaba como id: el visor
    tendrá que usar `slug` para `?stop=` y `id` para el resto (0.5). El id de
    capítulo es un UUID aleatorio asignado al insertar.
  - `arrivalMode` va en minúscula en el documento, como en el cliente.
  - El ETag es `W/"<version>-<hash de los input_hash de los tramos>"`; el
    endpoint del viaje no lleva ETag todavía (llega con el `GET` del
    itinerario de M1).
  - `tsx` como dependencia de desarrollo de `web/` y tipos de `node` en su
    `tsconfig` para los scripts.
- **0.4** (2026-12-11) `web/` con Vite 8, React 19, React Router 8,
  Tailwind 4, Vitest 5 y TypeScript 7; visor de la v1 portado con sus tests
  (324). Store por viaje en un contexto (`TripStoreProvider`), geometrías por
  parámetro (`GeometryTable` por parada de llegada), `withBase` con URLs
  absolutas, fechas en días relativos y paradas anidadas en capítulos con
  `arrivalMode`/`arrivalVia`. Desviaciones:
  - El loader devuelve el viaje aplanado (`stops` con `chapterId`) para que
    el visor apenas cambie.
  - Islandia sale de un fixture (`web/src/fixtures/`) hasta que 0.5 lea la
    API. Las 45 fotos se sirven estáticas desde `web/public/photos` hasta M5.
  - Fuentes con `@fontsource`, servidas desde el propio sitio.
- **0.6** (2026-12-11) `deploy/terraform/` (EC2 `t4g.small` en `eu-west-3`,
  security group sin 22, EIP, IAM con SSM, ECR y S3, rol OIDC de GitHub
  limitado a `main`, alerta de presupuesto), user-data con Docker y swap,
  `compose.yml`, `Caddyfile` y ADR 0003. Validado con `terraform validate`,
  `tflint` y el compose local; nada ejecutado contra AWS. Desviaciones:
  - `create_github_oidc_provider` por si la cuenta ya tiene el proveedor
    OIDC de GitHub.
  - La instancia ignora cambios de AMI y de user-data para no recrearse y
    perder la base de datos.
  - El presupuesto cubre toda la cuenta: filtrar por etiqueta exige
    activarla antes en facturación.
- **0.5** (2026-12-11) El visor lee la API; Spring sirve la SPA y las OG.
  springdoc 3.2.1 con Swagger UI en `/swagger-ui`; `OpenApiContractTest`
  escribe `api/openapi.json` (claves ordenadas) en `mvn verify` y la CI falla
  si difiere. `web/src/api/schema.d.ts` sale de él (`npm run api:types`) y el
  loader de `/t/:slug` llama a la API con `openapi-fetch`; `src/lib/apiTrip.ts`
  adapta la respuesta (el `slug` de la parada es su `id` en el cliente y en
  `?stop=`) y la valida con el loader. Estados de carga, «Viaje no encontrado»
  (404) y error genérico. `platform` sirve la SPA (`tripmap.web.dist` o
  `classpath:/static/`) con fallback a `index.html`; `trips` inyecta
  `<title>` y `og:*` (escapados) en `/t/{slug}`, y 404 con el index intacto si
  no existe o no es público. Proxy de `/api` en Vite. E2E de Playwright en
  `web/e2e/` (layout de escritorio y móvil portado de la v1, con la API
  simulada desde el seed) y job `e2e` en la CI. Desviaciones:
  - `openapi-typescript` 7 necesita la API de compilador de TypeScript 5 y el
    proyecto usa TypeScript 7: `api:types` lo lanza con `npx -p typescript@5.9
    -p openapi-typescript@7.13`, sin dependencia de desarrollo.
  - La geometría pasa de `Map` a records (`TripGeometry`) para que el contrato
    tenga tipos; los DTO del itinerario llevan `@Schema` (los campos nulos
    son `required` y `nullable`). `ChapterDoc.id` es obligatorio en el
    contrato: M1 separará entrada y salida.
  - Un asset que falta (ruta con extensión) responde 404 y no `index.html`.
  - `server.forward-headers-strategy: framework` para que `og:url` y
    `og:image` usen el host público detrás de Caddy.
  - El e2e usa los CDN reales del mapa (como la v1); ignora los 404 de
    `/api/v1/` en la consola, que son los esperados del test de viaje
    inexistente.
  - No se ha hecho `/s/{token}` (M3).
- **0.7** (2026-12-11) Despliegue continuo preparado; el despliegue real queda
  pendiente de los pasos manuales de `deploy/README.md` (`terraform apply`,
  DNS, `.env`, variables de GitHub y primer push de PostGIS a ECR).
  `Dockerfile` en la raíz (Node, Maven con Temurin 25 y JRE 25 con usuario no
  root y `curl`; la SPA entra en `classpath:/static/`), validado en local con
  el compose: `/t/islandia-2026` y `/actuator/health` responden. Workflow
  `deploy.yml` (tras la CI verde en `main`, build arm64 nativo, ECR, SSM con
  healthcheck y vuelta a la imagen anterior), segundo repositorio ECR
  `tripmap-postgis` (el workflow de PostGIS publica también ahí con
  `DEPLOY_ENABLED`), `pg_dump` nocturno con temporizador de systemd.
  Desviaciones:
  - Los ficheros de `deploy/` llegan a la instancia por S3 (prefijo `deploy/`
    del bucket de fotos) y no dentro del comando de SSM, para no depender del
    tamaño máximo de los parámetros; el rol de GitHub tiene `s3:PutObject` solo ahí.
    Nueva variable de GitHub `PHOTOS_BUCKET`.
  - El volumen de PostgreSQL se monta en `/var/lib/postgresql` y no en
    `.../data`: la imagen 18 guarda los datos en un subdirectorio y el
    montaje antiguo los habría dejado en un volumen anónimo.
  - El `Dockerfile` copia el seed de `api/` a la etapa de Node porque el
    typecheck de `web/` lo importa.
  - Las unidades de systemd de la copia van en el user-data, que la instancia
    ya creada ignora (`ignore_changes`): en una instancia ya existente hay
    que instalarlas a mano o recrearla.
- **1.1** (2026-12-11) Registro y login con Argon2id y JWT RS256, `GET /me` y
  ADR 0004. Spring Security 7.2 con resource server; `SessionIssuer` emite el
  token de acceso (15 min, `kid`, `roles`, `jti`); clave RSA en PEM por
  `TRIPMAP_JWT_PRIVATE_KEY`/`PUBLIC_KEY` o generada en memoria fuera de
  `prod`; 401 y 403 como ProblemDetail; `identity.CurrentUser.id()` para el
  resto de módulos; esquema `bearer` en OpenAPI según las mismas reglas que
  el filtro. Sin changelog nuevo: `app_user` ya tenía todo. Desviaciones:
  - El registro responde 202 sin cuerpo exista o no el email, y no devuelve
    token (motivo en la ADR).
  - Argon2id con los parámetros de OWASP (19 MiB, t=2), por encima de
    `defaultsForSpringSecurity_v5_8()`.
  - `platform.ValidationProblemHandler` sustituye al manejador de errores
    por defecto de Boot para que los 400 de Bean Validation lleven
    `errors[]` con `pointer`, `code` y `message`, como el itinerario.
  - Una ruta desconocida bajo `/api/` fuera de `auth` y `public` da 401 antes
    que 404 (se ajustó `TripPageTest`).
  - El compose de producción activa el perfil `prod` y pasa el par RSA y el
    `iss` (`https://<dominio>`); el local usa el perfil `local`.
  - Spring Security 7 añade `resource_metadata` (RFC 9728) a la cabecera
    `WWW-Authenticate`.
- **1.2** (2026-12-11) Refresh opaco de 256 bits guardado como SHA-256 en
  `refresh_token`, cookie `tripmap_refresh` (`HttpOnly; Secure;
  SameSite=Strict; Path=/api/v1/auth`), rotación con `FOR UPDATE`, reutilización
  fuera de una gracia de 10 s que revoca la sesión entera, logout (204),
  cabecera `X-Requested-With: tripmap` obligatoria en refresh y logout,
  limpieza diaria y `tripmap.registration.enabled` (cerrado en `prod`).
  Desviaciones: `family_expires_at` con CHECK (30 días el token, 90 la
  sesión); dentro de la gracia, 401 sin borrar la cookie para que el cliente
  reintente; una cuenta desactivada revoca su sesión; `Secure` siempre activo.
- **1.3** (2026-12-11) Acceso con Google por OIDC con PKCE hecho por el
  servidor, `user_identity`, vinculación solo con email verificado,
  `GET /auth/providers` y ADR 0005; tests con WireMock como proveedor.
  Desviaciones: un email no verificado tampoco da de alta; descubrimiento
  OIDC perezoso; sesión HTTP solo en la cadena del baile; sin client-id el
  acceso con Google queda desactivado y la app arranca igual.
- **1.4** (2026-12-11) Límite de peticiones en auth con Bucket4j en memoria,
  por IP y por email en el login (429 con `Retry-After`), y cuotas por
  cuenta en `user_quota` con reserva atómica (409 `quota-exceeded`),
  cableadas solo para viajes. Desviación: la IP sale de la última entrada de
  `X-Forwarded-For` (la que pone Caddy), no de `forward-headers-strategy`.
- **1.5** (2026-12-11) CRUD de viajes y `TripAccessPolicy` (404 si no puedes
  leer, 403 si lees pero no editas; admin por el claim `roles`).
  `GET/POST /trips` y `GET/PATCH/DELETE /trips/{id}`, `ETag` `"<version>"` y
  PATCH como JSON Merge Patch con `If-Match` (428/412). Desviaciones:
  `If-Match` acepta también `W/"<version>"`; `featured` solo lo cambia un
  admin; el slug no se regenera al cambiar el título.
- **1.6** (2026-12-11) `GET/PUT /trips/{id}/itinerary` con `ETag`/`If-Match`
  y ADR 0006. El PUT sube la versión del viaje antes de escribir (412 también
  ante una carrera real), aplica el documento por ids con upserts SQL y
  descarta los `route_segment` cuyo `input_hash` cambia. Desviaciones: los
  capítulos nuevos van sin id (lo asigna el servidor), con un contrato de
  entrada `ItineraryInput`; ids de otro viaje dan 422; límite de 2 MB (413).
- **1.7** (2026-12-11) `ItineraryValidator` con todas las violaciones como
  `{pointer, code, message}` y ProblemDetail 422; `contract-fixtures/itinerary`
  con 6 casos válidos y 54 inválidos que pasan en JUnit y en Vitest.
  Desviaciones: no se exigen días no decrecientes (la v1 tampoco); los
  capítulos sin paradas se rechazan; `dayStart`, `width` y `height` pasan a
  `Integer` para poder validar su ausencia.
- **1.8** (2026-12-11) `AuthorizationCoverageTest` cruza todos los endpoints
  registrados con una tabla de casos por llamante y visibilidad, y falla si
  falta alguno; `MilestoneOneAcceptanceTest` prueba el criterio de hecho de
  M1; `TripQuotaTest` añade altas rechazadas, cuotas independientes y edición
  con la cuota agotada. No apareció ningún endpoint mal autorizado.
  Desviación: `/oauth2/**` queda fuera de la tabla (lo cubre
  `GoogleLoginTest`).
- **1.9** (2026-12-11) Web: login, registro, «Entrar con Google», sesión
  silenciosa (token solo en memoria, una sola renovación a la vez, reintento
  tras 401 y renovación antes de caducar) y «Mis viajes» con alta y borrado.
  Desviaciones: el refresh del arranque no reintenta; el registro intenta
  entrar con las mismas credenciales; el proxy de Vite cubre `/oauth2`.
- **2.1** (2026-12-12) `lib/editor.ts`: borrador del itinerario con
  operaciones puras de capítulos y paradas, `toInput` (capítulos nuevos sin id,
  slugs generados desde el nombre y únicos) y `validateDraft`, que reutiliza el
  esquema Zod y las reglas de coherencia del loader (`coherenceViolations`) y
  devuelve todos los errores con los mismos punteros que el servidor. Store del
  editor aparte del visor, con los errores del servidor guardados por ids.
  Desviaciones: subir y bajar no cruza capítulos; la primera parada pierde el
  modo de llegada tras cada operación.
- **2.2** (2026-12-12) Editor en `/mis-viajes/:id/editar`: carga el viaje y
  el itinerario con sesión; formulario del viaje con `PATCH` (merge patch con
  solo lo cambiado e `If-Match`) y capítulos con título, subtítulo, color,
  orden y borrado sobre el store del editor. Enlace «Editar» en «Mis viajes».
  Desviación: el `PATCH` y el `PUT` del itinerario comparten versión, así que
  el store la actualiza tras guardar los datos del viaje.
- **2.3** (2026-12-12) Paradas en el editor: lista por capítulo con la
  seleccionada desplegada, subir, bajar, mover de capítulo y borrar; formulario
  con nombre, título, país, días, coordenadas, modo de llegada (no en la
  primera) y Markdown con vista previa. Los errores de cliente y servidor van a
  su campo y marcan la fila. Desviación: `arrivalVia` solo se cuenta y se vacía;
  editarlo queda para el mapa.
- **2.4a** (2026-12-12) `GET /api/v1/geocode?q=&limit=` en el módulo nuevo
  `geocoding`: proxy de Nominatim con User-Agent propio, caché permanente en
  `geocode_cache` (también los vacíos), un turno por segundo para toda la app
  (503 si la espera pasa de 2 s) y 30 búsquedas por minuto y usuario. Devuelve
  `coords` en `[lng, lat]`, como las paradas. Desviación: el límite por usuario
  lo aplica el controlador, porque el filtro corre antes de la autenticación.
- **2.4b** (2026-12-12) Mapa del editor: paradas y tramos rectos como fuentes
  GeoJSON que siguen al store con `setData`; clic en una parada la selecciona y
  clic en el mapa coloca la seleccionada. Buscador de lugares accesible contra
  `/geocode` con debounce y cancelación, que rellena coordenadas, país y, si
  falta, nombre. Desviación: los tramos del editor son rectos, no el spline.
- **2.5** (2026-12-12) Guardar el itinerario: «Guardar» hace `PUT` con
  `If-Match` y el estado se ve («Cambios sin guardar», «Guardando…»,
  «Guardado»). Con errores del cliente no envía y muestra «N errores», que
  lleva al primero. El 412 abre un aviso con «Recargar la versión guardada» y
  «Sobrescribir con mis cambios» (GET para el ETag y otra vez el PUT); el 422
  pinta cada puntero en su campo y abre la primera parada; red, 5xx y 428 dan
  un error reintentable. Aviso al salir con cambios (`useBlocker` y
  `beforeunload`). Vista del dueño en `/mis-viajes/:id/ver` con los endpoints
  privados y sin geometrías de carretera (spline o arco), con «Ver» en «Mis
  viajes» y «Ver en el visor» en el editor. Desviaciones:
  - Las acciones de guardado viven en el store y reciben un `ItineraryApi`
    (`api/itinerary.ts`), para probarlas sin red.
  - Lo editado con el PUT en vuelo se conserva: el borrador sigue sucio y
    recibe los ids de los capítulos nuevos y los slugs asignados
    (`adoptSaved`); si no, el siguiente guardado duplicaría esos capítulos.
  - Un itinerario sin paradas no abre el visor: mensaje con enlace al editor.
- **2.6** (2026-12-12) E2E del criterio de hecho (`editor-flow.spec.ts`): desde
  «Mis viajes», 3 capítulos y 10 paradas con buscador y clic en el mapa, guardar
  y recorrerlas en el visor; `MilestoneTwoAcceptanceTest` en la API. Encontró que
  el mapa del editor tenía altura 0 (la hoja de MapLibre fuerza `position:
  relative`). Review de M2 aplicada: «Sobrescribir» marca como nuevos los
  capítulos borrados en el servidor, guardar viaje e itinerario se serializa,
  colocar con clic solo si la parada no tiene coordenadas («Mover en el mapa»),
  `TripDetails.canEdit` para no abrir el editor en viajes ajenos, `/geocode` a 10
  por minuto, caché sin `limit` en la clave con purga a 90 días y búsquedas
  iguales agrupadas.
- **2.7** (2026-12-12) Descartado en M2: el visor no admite cambiar de viaje sin
  recrear el mapa (`MapView` lee las fuentes al crearlo y el store fija el viaje),
  así que la vista previa en vivo exige un cambio mediano. Se ve con
  «Ver en el visor».
- **Arreglos tras M2** (2026-12-14) `/auth/refresh` responde 204 sin cookie (el
  401 queda para la cookie que no vale) y el cliente lo trata como «no hay
  sesión» sin reintentar. Changelog `2.8-islandia-description`, que no es un
  slice: pone la descripción al viaje sembrado antes de que la semilla la
  trajera.
- **3.1** (2026-12-15) Límite de lectura pública: cubo `public-read` por IP
  (120 por minuto) para los `GET` de `/api/v1/public/**`, `/t/**` y `/s/**`,
  con 429 y `Retry-After` como los de auth. Un viaje `LINK` o `PRIVATE` da 404
  por su slug (test para los dos). Desviación: la visibilidad sale de
  `TripForm` en 3.2, junto al diálogo de compartir, para que ningún commit
  deje de poder cambiarla.
- **3.2a** (2026-12-15) API de enlaces compartidos en el módulo nuevo `sharing` y ADR 0007.
  `share_link` (changelog 3.2), `GET/POST /trips/{id}/share-links` y
  `DELETE .../{linkId}` solo para quien puede editar, y `GET /public/shared/{token}
  [/geometry]`. Del token (256 bits) solo se guarda su SHA-256 y se enseña una vez;
  revocar corta en la petición siguiente. Tope de 20 enlaces activos (409).
  `trips.SharedTrips` es la única puerta del módulo, y `TripView`/`GeometryView`/
  `TripGeometry` pasan a públicos (el esquema de OpenAPI no cambia). Desviación:
  el cubo `public-read` ya cubre estas rutas.
- **3.2b** (2026-12-15) Web: botón «Compartir» en el editor y diálogo nativo con la
  visibilidad (la guarda con el mismo `PATCH` e `If-Match` del store, así que no
  compite con el guardado del itinerario) y los enlaces: crear con caducidad, enseñar
  la dirección una sola vez («Cópialo ahora»), estado de cada uno y revocar.
  La lógica va en `lib/shareLinks.ts`. Desviación: la visibilidad sale de `TripForm`
  y se cambia solo en el diálogo; el botón enseña la actual. Nota: el e2e de layout
  «la pista del capítulo abierto cabe sin desplazarse» falló una vez con la suite
  entera y pasa suelto (carga de la máquina).
- **3.3** (2026-12-15) Catálogo en la portada (diseño C+, elegido el 2026-12-15).
  `GET /public/catalog` devuelve los viajes `featured` y `PUBLIC` en `journeys` (el
  más reciente primero) y `templates` (por título), cada uno con cifras y un
  `trace` de hasta 60 posiciones para dibujar su portada sin pedir la geometría;
  un minuto de caché pública. La portada abre con el primer viaje hecho y debajo la
  rejilla de itinerarios (con una segunda rejilla «Viajes hechos» si hay más de
  uno); la portada de cada tarjeta es el trazado de su ruta en SVG (`lib/catalogCover.ts`), sin fotos
  hasta M5. Desviaciones:
  - No se crea el módulo `catalog` del `CLAUDE.md`: hoy solo sería una consulta
    sobre `trip`, así que vive en `trips`.
  - Sin filtros: con una plantilla no hacen falta.
- **3.4** (2026-12-15) Primera plantilla, «Ring Road en 8 días»: 20 paradas en 4
  capítulos (Sur, Sureste, Norte, Oeste), días 1 a 8, sin fechas, fotos ni
  geometrías de carretera (el visor dibuja curvas). La genera
  `web/scripts/export-ring-road.ts` (`npm run export:ring-road`), con los textos
  escritos ahí y validada con el loader; los ids de parada son UUIDv5 de
  `slug/parada`, estables y distintos de los de Islandia. `IslandiaSeeder` pasa a
  `TripSeeder` y carga una lista de ficheros con la misma idempotencia por slug.
  Los tests validan todas las semillas con `ItineraryValidator` (el cargador no
  valida) y que los ids no choquen. **Los textos son un borrador y hay que
  revisarlos antes de fusionar: salen en la portada en cuanto se despliega.**
  Desviación: la propiedad `tripmap.seed.islandia` conserva su nombre aunque ya
  carga más de un viaje.
- **3.5** (2026-12-15) Duplicar una plantilla. `POST /trips/{id}/duplicate` con
  `{title, startDate}`: hace falta poder leer la plantilla (404 si no; 422
  `not-a-template` si es un viaje hecho), reserva la cuota de viajes (409) y crea un
  viaje hecho, privado, del usuario, con la fecha de inicio y `source_trip_id`.
  Los ids de capítulo y de parada son nuevos; los tramos calculados se copian
  porque su hash no depende de los ids. Web: diálogo de duplicar (nombre, día 1 y
  las fechas de cada capítulo antes de crear, lógica en `lib/duplicate.ts`) desde
  la tarjeta del catálogo y desde el visor de una plantilla; sin sesión lleva a
  `/login?next=` y vuelve a la misma página, y al crear va a Mis viajes.
  Desviaciones:
  - «Duplicar» vive solo en el catálogo y en el visor, no en Mis viajes (decidido
    con Unai el 2026-12-15).
  - El diálogo solo está en el DOM mientras está abierto: el visor ya tiene otro
    `<dialog>` (la galería) y un test las busca como único.
  - Al volver del login no se reabre el diálogo: hay que pulsar «Duplicar» otra vez.
- **3.6** (2026-12-15) Vista previa de `/s/{token}` y cierre de M3. `trips.TripPages`
  (público) construye las etiquetas de la cabecera y lo comparten `/t/{slug}` y
  `/s/{token}`; esta última, en `sharing`, añade `noindex` (cabecera y `<meta>`),
  `Referrer-Policy: no-referrer` (cabecera y `<meta>`, para que el token no salga hacia
  las teselas del mapa) y `Cache-Control: private, no-cache`; un enlace que no vale da
  el `index.html` intacto con 404. Web: ruta `/s/:token` con el visor de siempre y
  «Enlace no válido» para el 404. `MilestoneThreeAcceptanceTest` cubre el criterio de
  hecho de M3 con HTTP. Comprobado a mano con la API local y el navegador: registrarse,
  duplicar la plantilla con fecha, compartir por enlace, abrir `/s/{token}` sin sesión
  (ninguna petición lleva el token en `Referer`) y revocar (la recarga da 404).
  Desviación: al sacar la inyección de `TripPageController` el test de «cualquier otra
  ruta cae en el index» deja de usar `/s/token`, que ya tiene su controlador.
- **Portada con imagen de viaje** (2026-12-15) La portada del catálogo parecía un esquema, no
  un viaje. Ahora el viaje destacado es un banner con su foto a sangre y un degradado
  para leer el texto, y cada tarjeta usa una foto o, si no la tiene (las plantillas), una
  imagen de satélite de la zona (el servicio de Esri que ya usa el visor) con la ruta
  encima. `GET /public/catalog` añade `coverSrc`, `coverWidth`, `coverHeight` y
  `coverFocus`: la primera foto apaisada de la parada con más fotos. Van aplanados
  porque springdoc no describe bien un objeto nulable. Desviación: las tarjetas sin
  foto piden una imagen a Esri en el navegador (la CSP ya permite `img-src https:`).
- **Plantilla de las Dolomitas** (2026-12-15) La primera plantilla, «Ring Road en 8 días»,
  repetía el itinerario de Islandia. Se sustituye por «Dolomitas en 5 días»: 9 paradas en 3
  capítulos (Dolomitas orientales, Sella y Val Gardena, Funes y Bolzano), cada una con un texto
  que dice qué es el sitio y una cosa práctica para ir. Se genera con
  `web/scripts/export-dolomitas.ts` (`npm run export:dolomitas`). El changelog
  `3.7-quita-ring-road` borra la plantilla antigua de la base de datos (con test); la nueva
  la carga el seeder al arrancar. **Los textos siguen siendo un borrador por revisar.**
- **4.1** (2026-12-16) Cola de trabajos en el módulo nuevo `jobs`: tabla `job`,
  `JobQueue.enqueue` en la transacción en curso, un `JobHandler` por tipo,
  reclamación con `FOR UPDATE SKIP LOCKED`, cinco intentos con espera creciente y
  estado `DEAD`, y recuperación de un `RUNNING` de hace más de cinco minutos.
  Desviación: se adelanta a M4 porque M7 (rutas) la necesita. En local con
  `spring-boot:test-run` el sondeo está apagado (`tripmap.jobs.poll=false` de los
  tests): para probar trabajos a mano, `TRIPMAP_JOBS_POLL=true`.
- **7.1** (2026-12-16) Módulo `routing`: `RoutingService.drivingRoute`, cliente de
  OSRM a 1 petición por segundo, caché permanente en `route_cache` (también el
  «no hay carretera») y cuota de 200 rutas por usuario y día en `route_usage`.
  La línea se adelgaza (25 m) y los extremos se clavan en las paradas. Se
  adelanta a M4 con M7. Pendiente para 7.2: aplazar el trabajo, sin gastar
  intentos, cuando la cuota del día esté agotada.
- **7.2** (2026-12-16) Guardar o duplicar un viaje encola un trabajo `trips.route`
  por cada tramo en coche o autobús sin carretera; al arrancar se encolan los de
  los viajes ya guardados. Sin cuota, el trabajo se aplaza a mañana. Endpoint
  nuevo `GET /api/v1/trips/{id}/geometry`: la vista del dueño no pedía
  geometrías y un viaje privado nunca habría tenido carreteras. Probado contra el
  OSRM real: hay que pedir solo `gzip`, porque su `deflate` no lo descomprime
  Java.
- **7.3** (2026-12-17) `GET /api/v1/trips/{id}/suggested-order` en `trips`
  (`StopOrdering`, Java puro sin Spring, y `SuggestedOrder`): por capítulo,
  `{chapters: [{chapterId, stopIds}], currentDistanceM, suggestedDistanceM}`, con los
  metros en línea recta (haversine) del recorrido completo, concatenando capítulos.
  Los capítulos conservan su orden y cada parada se queda en el suyo; dentro de
  cada uno, vecino más cercano y 2-opt con la primera parada del capítulo fija y el
  final libre. Se prueban el orden original y el del vecino más cercano, ambos
  mejorados, y si ninguno es más corto se devuelve el original. Basta con poder
  leer el viaje (`requireReadable`): no cambia nada, y aplicarlo es un `PUT` del
  itinerario con `If-Match`. Los días (`day_start`/`day_end`) no se tocan: cómo se
  reasignan al aplicar el orden lo decide 7.4.
- **7.4** (2026-12-17) En el editor: la parada abierta enseña «132 km · 1 h 50 min por
  carretera» bajo el modo de llegada, y un botón «Sugerir orden» (sobre los capítulos)
  llama a 7.3 y, si mejora al menos un 5 %, ofrece «Aplicar»; el borrador queda sin
  guardar. `reorderStops` (`editor.ts`) mueve las paradas y deja los días de cada
  hueco donde estaban; formato y umbral en `distances.ts` y `suggestedOrder.ts`.
  API: `distanceM` y `durationS` (opcionales) en las propiedades de cada tramo de
  `/geometry`, solo los de OSRM. Desviaciones: con cambios sin guardar el botón se
  deshabilita con un texto que pide guardar; la línea de carretera solo se pinta
  mientras el borrador es lo leído del servidor (tras editar o guardar desaparece
  hasta recargar, porque estaría desfasada).
- **5.1 a 5.3** (2026-12-16) Módulo `media`: `POST /api/v1/trips/{id}/photos`, cuota
  de fotos y bytes, y dos JPEG (2048 y 480) derechos y sin metadatos; fecha y GPS
  del original quedan en columnas de `photo`. Almacén en S3, o en una carpeta sin
  bucket (desarrollo). Desviaciones: procesado en la propia petición y no en la
  cola (el cliente necesita las medidas al momento); JPEG y no webp; entrada solo
  JPEG o PNG; sin exigir email verificado; el test de S3 usa `adobe/s3mock`
  (MinIO ya no publica imágenes). Pendiente: `terraform apply` del salto 2 del
  IMDS, y borrar los ficheros y devolver la cuota al borrar un viaje.
- **5.4** (2026-12-17) `GET /media/{id}/large|thumb` sirve las fotos sin token
  (un `<img>` no puede enviarlo), con caché de un año `private, immutable`, su
  propio límite de 600 por minuto y por IP, y la subida devuelve el `src` que va
  en el documento. Desviación: la app sirve el fichero y no redirige a una URL
  firmada de S3, porque esa cambia cada hora y no se cachea. La dirección lleva el
  UUID de la foto, que solo está en el itinerario de su viaje: quien lo conoce la
  ve aunque el viaje sea privado.
- **5.5** (2026-12-17) Fotos en el editor: bloque «Fotos» en cada parada (añadir
  varias, pie, subir, bajar y quitar), con la foto subida al elegirla y guardada en
  el borrador con el resto. Sin `PATCH/DELETE /photos/{id}` ni encuadre (`focus`)
  por ahora: quitar una foto solo la saca del borrador y `PhotoSweeper` borra, cada
  seis horas, las fotos de más de un día que ningún viaje usa (quitadas, sin
  guardar o de viajes borrados: el FK pasa a `ON DELETE SET NULL`) y devuelve la
  cuota. Pendiente: encuadre y mostrar la miniatura en el visor (`thumbSrc` ya
  existe) y migrar las 45 fotos de Islandia (5.6).
  **Miniaturas en el visor** (2026-12-17): `GalleryThumbs`, `PhotoStrip`,
  `SheetPeek` y `OverviewChip` piden `thumbSrc(photo.src)` (`/thumb`, 480 px de
  lado largo; se pintan a 64 px como mucho). La galería a pantalla completa y
  `StopHero` siguen con la grande.
- **4.3** (2026-12-17) Borrado y exportación de la cuenta. `DELETE /me` pide el
  email y, si la cuenta tiene contraseña, la contraseña; borra la fila de
  `app_user` y las FK en cascada se llevan viajes, tramos, enlaces y sesiones.
  `GET /me/export` descarga un JSON con la cuenta, los viajes con su itinerario y
  los metadatos de las fotos (GPS incluido). `identity` no conoce a los demás
  módulos: define `AccountDataContributor` y `AccountDeleted`, y `trips` y `media`
  se anuncian (`media` borra los ficheros de S3 al confirmarse el borrado; lo que
  falle lo barre `PhotoSweeper`). Web: página `/mi-cuenta` con las dos acciones.
  Desviaciones: el borrado es síncrono y no un trabajo en segundo plano, porque
  la cascada es una sola sentencia y no hay nada lento (solo los ficheros, ya
  fuera de la transacción); y la política de privacidad queda pendiente, porque
  necesita decisiones de Unai (contacto, proveedores finales: correo y copias).
- **4.4** (2026-12-17) Administración mínima. `/api/v1/admin/**` exige el rol
  ADMIN en `SecurityConfig` (401 sin token, 403 sin el rol). Cuentas: listar,
  `disable` y `enable` (no se puede desactivar la propia, 409). Viajes: listar los
  que no son privados y `unpublish` (pasa a privado, quita `featured` y sube la
  versión). Desactivar una cuenta publica `AccountDisabled` y `trips` pasa a
  privado todo lo suyo, para que no quede nada visible de quien ya no puede
  entrar. Web: `/admin`, con enlace en la cabecera solo para administradores.
  Límites conocidos: el token de acceso de una cuenta desactivada vale hasta 15
  minutos; reactivar no republica sus viajes; despublicar un viaje no impide que
  su dueño lo vuelva a publicar (el remedio para el abuso es desactivar la
  cuenta). No hay forma de hacer administrador a alguien desde la app: se hace
  con SQL.
- **4.6 (parcial)** (2026-12-17) Cobertura y README. JaCoCo en `api/pom.xml`
  (informe en `target/site/jacoco` con `./mvnw verify`, mínimo del 80 % de
  instrucciones; medido: 94,6 % instrucciones y 94,1 % líneas). Web:
  `npm run test:coverage` con `@vitest/coverage-v8` (medido: 47,3 % de líneas).
  La CI sube los dos informes como artefactos y escribe el porcentaje en el
  resumen del job. README con el diagrama de la arquitectura y «Por qué así»
  enlazando a las ADR. Desviaciones: **sin SonarQube**, por decisión de Unai
  (2026-12-17): solo cobertura; y **el registro sigue cerrado**, porque depende
  de 4.2 (correo transaccional), aún sin hacer. ADR al día salvo dos decisiones
  marcadas (ADR) en la sección 2 que no tienen nota: la cola de trabajos en
  Postgres y el frontend (se deja Astro); quedan por escribir.
- **4.5 (preparado, apagado)** (2026-12-17) Copias externas con restic hacia
  Backblaze B2. `deploy/backup/offsite.sh` sube `/opt/tripmap/backups` con restic
  en un contenedor (`restic/restic:0.18.1`, multiarquitectura) y aplica
  `forget --prune` (7 diarias, 4 semanales, 6 mensuales). `pg-dump.sh` lo lanza al
  final, solo con un volcado válido; sin `/opt/tripmap/restic.env` sale con 0 y
  dice que no está configurado. `deploy/backup/restore-drill.sh` restaura la
  última instantánea y carga el volcado en un PostGIS efímero (la imagen de la
  base de producción) y comprueba `count(*) FROM trip > 0`. `remote-deploy.sh` y
  `deploy.yml` llevan los dos scripts a la instancia como `pg-dump.sh`; no hay
  cambios en Terraform ni en el user-data. Probado en local con un repositorio
  restic local y un volcado de prueba (copia, retención y ensayo), y con
  shellcheck. Desviaciones: **las fotos no entran todavía**. Ya están en S3
  (11 nueves de durabilidad); copiarlas exige un `aws s3 sync` a disco local (el
  disco de un `t4g.small` es de tamaño fijo y crecería con cada foto) o un
  contenedor con rclone y credenciales del rol; se decide cuando haya fotos
  reales y se sepa el volumen. El «aviso si la copia no llega» tampoco está: un
  fallo deja `tripmap-backup.service` en error, sin notificación. Falta (lo hace
  Unai, pasos en `deploy/README.md`): cuenta y bucket en B2 con clave de
  aplicación limitada, `restic.env` por SSM, `restic init` y el primer ensayo.
  Mientras no exista el fichero, el slice sigue apagado.
- **4.5 (aviso)** (2026-12-18) Aviso por correo si la copia nocturna no llega
  («dead man's switch»). `pg-dump.sh` publica `TripMap/BackupSucceeded`
  (`Kind=local` tras el volcado válido; `Kind=offsite` tras una subida buena y solo
  si existe `restic.env`) con la AWS CLI snap de la instancia, la región por IMDSv2
  y el rol de instancia; si publicar falla, solo avisa en el log. Terraform
  (`backup_alarm.tf`): tema SNS `tripmap-alerts`, suscripción por correo
  (`alerts_email`, por defecto `budget_email`) y una alarma por tipo con periodo de
  1 h, 26 periodos y `treat_missing_data = breaching`; la de `offsite` solo con
  `offsite_backup_alarm_enabled` (false). `cloudwatch:PutMetricData` en el rol,
  acotado al espacio de nombres `TripMap`. Probado el script con stubs de `curl` y `aws` (publica y tolera el fallo);
  `terraform fmt -check` y `validate` en verde; no se ha hecho `apply`. Falta
  (Unai): desplegar, `terraform apply` y confirmar la suscripción SNS desde el
  correo; al activar B2, `offsite_backup_alarm_enabled = true`. Desviación: la
  primera alarma puede saltar una vez hasta el primer dato.
- **4.2 (backend)** (2026-12-17) Verificación de email y recuperación de contraseña,
  con envío simulado. Tabla `email_token` (changelog `4.2-email-token.sql`): tokens de
  256 bits en base64url guardados solo como SHA-256, de un solo uso (se gastan con un
  único `UPDATE ... RETURNING`), con propósito (`VERIFY_EMAIL` 48 h, `RESET_PASSWORD`
  1 h); pedir uno nuevo borra los anteriores sin usar del mismo propósito. Endpoints:
  `POST /auth/verify-email`, `POST /me/verify-email` (reenvío, 3 por hora y usuario),
  `POST /auth/password-reset` (202 siempre, exista o no la cuenta; límite por IP y,
  contando todas las peticiones, por email) y `POST /auth/password-reset/confirm`
  (contraseña con las reglas del alta, revoca todos los refresh y no abre sesión). Token
  desconocido, usado, caducado o de otro propósito: el mismo 400
  `invalid-email-token`. El alta encola el correo de verificación en su transacción.
  Los correos van por la cola (`identity.email`): el trabajo lleva solo usuario y
  propósito, y el token se crea al enviarlo, para que nunca quede en claro en la tabla
  `job`. `Mailer` escribe en el log destinatario y asunto; el enlace, solo con
  `tripmap.mail.log-links` (activo en los tests, apagado por defecto y en `prod`, donde
  además la API no arranca si se activa). Los enlaces salen de `tripmap.mail.web-base-url`
  (en `prod`, `TRIPMAP_WEB_BASE_URL` o, si falta, el `iss` del JWT, que ya es
  `https://<dominio>`), nunca del `Host` de la petición. `tripmap.mail.require-verified-email`
  exige el email verificado para publicar (crear o pasar un viaje a público o por
  enlace) y subir fotos, con 403 `email-not-verified` después del 404/403 de
  `TripAccessPolicy`; se lee de la base, no del token. Desviaciones:
  - **Envío simulado**: no hay proveedor ni dominio con SPF y DKIM (decisión de Unai,
    2026-12-17). Sin SMTP ni dependencias de correo.
  - **El flag está apagado en `prod`** (y en los tests, salvo
    `EmailVerificationRequiredTest`): sin correo real ninguna cuenta con contraseña
    podría publicar. Por defecto está activo.
  - **Sin pantallas**: van en otro slice, tras una maqueta (`/verificar-email?token=` y
    `/restablecer?token=`).
  - Las cuentas sin contraseña (solo Google) y las desactivadas no reciben correo de
    restablecer; restablecer no marca el email como verificado; la exigencia mira a
    quien hace la acción, sin excepción para administradores.
  - Tras restablecer, un token de acceso ya emitido vale hasta 15 minutos.
  - Con `spring-boot:test-run` la cola no se vacía sola: para «enviar», `TRIPMAP_JOBS_POLL=true`.
  - `deploy/compose.local.yml` (perfil `local`) apaga la exigencia y escribe el enlace en el
    log con `TRIPMAP_MAIL_REQUIREVERIFIEDEMAIL=false` y `TRIPMAP_MAIL_LOGLINKS=true`.

  **Pendiente:** proveedor de correo y dominio (sección 7), las pantallas web y
  activar `require-verified-email` en `prod` cuando el correo sea real.
- **5.6** (2026-12-17) Las 45 fotos de Islandia pasan al almacén de fotos. No lo
  ejecuta nadie a mano: `media.IslandiaPhotoMigration` corre tras cada arranque
  (`ApplicationReadyEvent`, en un hilo aparte para no retrasar el healthcheck) y
  busca, con `trips.LegacyPhotos`, las fotos del viaje cuyo `src` sigue siendo
  `/photos/islandia/*.jpg`. Lee el original de los estáticos de la SPA
  (`SpaIndex.file`: `tripmap.web.dist` o `classpath:/static/`, donde el Dockerfile
  mete `web/dist`, que trae `public/photos`), lo pasa por el mismo `PhotoProcessor`
  que una subida y, en una transacción por foto, bloquea el viaje, comprueba que
  la foto sigue sin migrar, reescribe su `src` a `/media/{id}/large` con las
  medidas nuevas (pie, fecha, encuadre y orden se quedan), sube la versión, crea
  la fila de `photo` (fecha y GPS en sus columnas, como una subida) y guarda las
  dos variantes. Si algo falla, esa foto se queda con la ruta antigua, la app
  arranca igual y el siguiente arranque la reintenta; el id sale de la ruta, así
  que un intento cortado no deja duplicados. No consume cuota (el dueño es la
  cuenta del autor) y `PhotoSweeper` no la toca porque el viaje la usa. En
  producción sin bucket no hace nada, para no dejar el documento apuntando a
  ficheros en el `/tmp` del contenedor. En los tests no corre al arrancar
  (`tripmap.photos.migrate-islandia=false`); `IslandiaPhotoMigrationTest` la
  prueba con los originales de verdad. Desviaciones: la versión sube una vez por
  foto (45 en total), no una por arranque; el visor sigue usando la foto grande y
  no la miniatura (pendiente de 5.5). **Pendiente:** comprobar en producción que
  `/t/islandia-2026` ya pide `/media/...` y, en un PR posterior, borrar
  `web/public/photos/islandia/`. Ese PR tiene que cambiar también el seed (o
  llevar los originales a otro sitio del jar): una base nueva sembraría rutas que
  ya no existen y no tendría de dónde migrarlas; adaptar `IslandiaPhotoMigrationTest`,
  que lee los originales de `web/public/photos/islandia`, y comprobar antes en la base
  que ningún otro viaje apunta a `/photos/islandia/` (solo se duplican plantillas, pero
  un `src` se puede escribir a mano).
- **5.6 (cierre)** (2026-12-17) Comprobado en producción: las 45 fotos de
  `islandia-2026` apuntan a `/media/...` y ninguna a `/photos/islandia/`. Se borra
  `web/public/photos/islandia/` (unos 10,6 MB menos en el bundle y en el jar) y,
  con ella, el código que solo servía para esa migración: `media.IslandiaPhotoMigration`,
  `trips.LegacyPhotos`, `SpaIndex.file()`, la propiedad `tripmap.photos.migrate-islandia`
  y `IslandiaPhotoMigrationTest`. Es código muerto: producción ya está migrada y
  `TripSeeder` no reescribe un viaje que ya existe (solo añade tramos de carretera
  que falten), así que el documento de producción no cambia. Salida elegida para las
  bases nuevas: el seed de Islandia deja de llevar fotos (`export-islandia.ts` escribe
  `photos: []`; `islandia-input.ts` las conserva para los tests de `web/`, que no
  necesitan los ficheros). Una base nueva siembra Islandia sin fotos en lugar de 45
  rutas rotas. Comprobado antes con grep: ningún otro viaje, plantilla, e2e ni fixture
  apunta a esos ficheros (las rutas `/photos/...` de `contract-fixtures/` son cadenas
  de prueba que nunca se piden). Los tests que leían las fotos del seed
  (`PublicTripApiTest`, `TripPageTest` y `CatalogApiTest`) ahora esperan un viaje sin
  fotos, y la prueba de la portada del catálogo (apaisada de la parada con más fotos)
  pasa a un viaje creado en el propio test.
- **Decisiones del 2026-12-17** (2026-12-17) El proveedor de correo (Brevo) queda
  aplazado hasta tener dominio propio, y la cobertura de 4.6 va sin SonarQube
  (sección 7 y 4.6 actualizadas). Desviación: `OpenApiContractTest` normaliza los
  finales de línea a `\n` antes de escribir `api/openapi.json`, para que Windows no
  deje el fichero con finales mixtos.
- **4.2 (seguridad)** (2026-12-17) Cierra la contraseña heredada de un alta ajena:
  alguien registraba con contraseña el email de otra persona, esa persona confirmaba
  el enlace y la cuenta quedaba verificada con la contraseña del otro (y entrar con
  Google después ya no la descartaba, porque el email constaba verificado). Opción
  elegida, variante de la (a): `POST /auth/verify-email` solo verifica si la petición
  trae la cookie de refresh de una sesión viva de esa misma cuenta (la cookie va a
  `/api/v1/auth`, así que la web la manda sola desde el mismo navegador, y la web ya
  entra con la contraseña justo después del alta). Quien abrió la sesión conoce la
  contraseña y quien abre el enlace recibe el correo: son el mismo, y la contraseña
  sigue. Sin esa sesión responde 403 (`verification-needs-session`) y **no gasta el
  token**: no se verifica ni se descarta nada. No hace falta columna nueva ni
  changelog. Se descartan (b) y (a) tal cual («sin sesión, descarta la contraseña»)
  porque romperían el caso del móvil quitándole la contraseña al dueño, y la cuenta
  se quedaría sin forma de entrar (el restablecimiento no se manda a cuentas sin
  contraseña); y (c) porque necesitaba una columna y dejaba la cuenta verificada con
  la contraseña ajena hasta que el dueño entrara con Google. El dueño del email que
  no creó la cuenta la recupera por los dos caminos que ya descartan la contraseña
  ajena: Google (cuenta sin verificar, como antes) o restablecer la contraseña, que
  ahora además marca el email como verificado. `PasswordResetRequest` valida el email
  con `@Email`. `EmailTokensConcurrencyTest` lanza a la vez dos `consume` del mismo
  token (verificación y restablecimiento) y comprueba que gana uno: `consume` ya era
  un `UPDATE … WHERE used_at IS NULL … RETURNING`, no ha hecho falta cambiarlo.
  Desviación que empeora un caso: abrir el enlace en un dispositivo sin sesión (el
  móvil) ya no verifica; hay que entrar allí antes, o abrirlo en el navegador donde se
  entró. La cookie solo cuenta con la cabecera `X-Requested-With: tripmap`, como en
  `refresh` y `logout`. La página `/verificar-email` de la web aún no existe; cuando
  se haga, tiene que llamar a verificar después de renovar la sesión (un refresh ya
  rotado no vale) y, ante el 403, pedir entrar y reintentar con el mismo token. No hay
  cuentas verificadas con el flujo anterior que revisar: el envío es simulado y
  ninguna página llamaba a `verify-email`.
- **6.2** (2026-12-17) Agrupado de fotos en un módulo nuevo `ingest`
  (`PhotoClusterer`, `PhotoClusters`, `PhotoGroup`), sin endpoints: lo usará la API
  de propuestas (6.4). Una sola consulta SQL: `ST_ClusterDBSCAN` sobre los puntos
  proyectados a UTM de la zona del centroide del viaje (326xx norte, 327xx sur;
  3857 estira 2,3 veces a 64 N y daría `eps` falsos) y, dentro de cada cluster,
  `LAG(taken_at)` más un `count(*) FILTER` acumulado para abrir otra visita cuando
  el hueco supera `gapHours`. Valores por defecto: `eps` 300 m, `minPoints` 1,
  `gapHours` 6 (a calibrar en 6.6). Devuelve los grupos por hora (centroide,
  primera y última hora, ids de fotos por hora), las fotos sin GPS y el ruido.
  Sin GPS: no entran en el agrupado. Sin hora: entran en el cluster espacial pero no
  cortan, y se quedan en la última visita del cluster; un grupo sin ninguna hora
  va el último. Con `minPoints` > 1 el ruido se devuelve aparte, no se descarta.
  Límite conocido: una sola zona UTM, mal para viajes que dan la vuelta al mundo.
  Sin changelog: `photo_trip_idx` basta. Test con `fixtures/photos.csv`, sintético
  (formato `lat,lng,taken_at`; 2 fotos sin GPS, 1 sin hora, dos sitios a 1 km y una
  vuelta al mismo sitio por la noche). Falta: **6.1** (sustituir el CSV por el de las
  fotos reales de Islandia y recalcular los números esperados del test) y **6.6**
  (calibrar `eps` y `gapHours` con él).
- **6.3** (2026-12-17) Geocodificación inversa en `geocoding`: `ReverseGeocoder.reverse(lat, lng)`
  (público, devuelve `Optional<ReversePlace(name, country)>`) y `NominatimClient.reverse`
  (`/reverse`, `zoom=14`, mismo cliente, User-Agent y `Accept-Language`). Nombre: `city`, `town`,
  `village`, `municipality`, `hamlet`, `suburb`, `city_district`, `county`, `state`, y si no `name` o el
  primer tramo de `display_name`; país en mayúsculas (nulo si Nominatim no lo da). Caché en
  `reverse_geocode_cache` (changelog `6.3`), clave la celda de 0,001 grados (`round(x*1000)`): 111 m de alto
  y 49 m de ancho a 64 N, lo bastante fino para no mezclar pueblos vecinos y lo bastante grueso para que
  las fotos de una visita compartan resultado. Se pregunta por el centro de la celda, así el resultado no
  depende de qué foto llegó antes. «Sin lugar» (`{"error"}`) se guarda con `name` nulo; los fallos no se
  guardan y salen como `GeocodingUnavailableException`. TTL y purga como la búsqueda directa.
  **1 petición por segundo:** limitador en proceso, el `UpstreamThrottle` que ya existía y comparten
  búsqueda e inversa (global, entre hilos, una instancia); no por la cola de trabajos porque ya
  habrá un trabajo de importación (6.4) que llama a esto y encolar cada punto sumaría una cola dentro de
  otra sin ganar nada con una instancia. Desviación mínima: `acquire(Duration)`; la inversa espera su
  turno hasta 10 min en vez de los 2 s de `max-wait` (que dan 503 a una búsqueda interactiva), porque es
  trabajo de fondo y un lote de N grupos tarda N s. Reserva huecos de uno en uno, así que no deja sin turno
  a las búsquedas. `ingest.PhotoGroupNamer.name(List<PhotoGroup>)` devuelve un `Optional<ReversePlace>`
  por grupo y en orden; bloquea, para llamarlo desde un trabajo, no desde HTTP. Sin endpoints ni cambio
  en `openapi.json`.
- **Menores de las revisiones** (2026-12-17) `activeSessionUser` rechaza también la cuenta desactivada, con test y un test de punta a punta (enlace sin sesión, 403, dueño entra con Google, contraseña descartada); fuera `StopOrdering.length` estático; imports en `PhotoClusterer`. El e2e inestable de «salir» era un fallo de la app: `navigate` resolvía con la página protegida aún montada y el cierre de sesión la redirigía a `/login`. Ahora `signingOut` (store de auth) frena esas redirecciones y la sesión se cierra en el loader de la portada, cuando la navegación llega (también tras confirmar «Salir sin guardar» en el editor).
- **6.4a** (2026-12-18) Primera mitad de 6.4: generar y listar propuestas. En `ingest` (usa `trips.SharedTrips.requireEditable` y `jobs`, sin tocar `trips`). Changelog `6.4`: `stop_proposal_batch` (un lote por viaje, `unique trip_id`, `status PENDING|READY|FAILED`, recuentos de fotos sin GPS y de ruido) y `stop_proposal` (`position`, lat/lng, `name`/`country` nulos, horas de cámara, `photo_ids uuid[]`, `status PENDING|ACCEPTED|DISCARDED`, listo para 6.4b). `POST /api/v1/trips/{id}/stop-proposals` autoriza primero (404/403), reserva el lote en PENDING y encola `ingest.proposals` (`enqueueIfAbsent` por viaje): 202 con el lote. El trabajo agrupa (`PhotoClusterer`), nombra (`PhotoGroupNamer`, fuera de transacción) y guarda en una sola transacción; READY, con cero propuestas si no hay fotos con GPS. Si falla, el lote queda FAILED y se relanza la excepción para los reintentos de la cola (un éxito posterior lo deja READY; tras 5 intentos queda FAILED y se puede volver a pedir). `GET` del mismo recurso: el lote con las propuestas por `position` (cronológico, sin hora al final); 404 si no hay lote; solo quien edita (403 si solo lee) porque la posición de las fotos es privada; no se loguea nada de ellas. **Regenerar** reutiliza el lote (mismo id): borra las propuestas PENDING y guarda las nuevas, pero conserva las ACCEPTED y DISCARDED y no vuelve a proponer un grupo cuyas fotos ya estén todas en una propuesta decidida; las posiciones se renumeran 0..n-1 sobre todo el lote. Mientras se regenera, el GET enseña el lote PENDING con lo anterior. Desviación: un lote por viaje en vez de historial de lotes (más simple, y 6.4b no necesita el pasado). Tests: `StopProposalApiTest` (autorización, trabajo con fixture y Nominatim simulado, regeneración, sin fotos, fallo de geocodificación) y dos reglas en `AuthorizationCoverageTest`. **6.4b** (aceptar/corregir/descartar con `If-Match`) pendiente.
- **6.4b** (2026-12-18) Segunda mitad de 6.4: aceptar, corregir y descartar. `POST /api/v1/trips/{id}/stop-proposals/{proposalId}/accept` con `If-Match` del itinerario y cuerpo opcional de corrección (`name`, `country`, `lat`+`lng` juntos, `chapterId`, `dayStart`, `dayEnd`): 200 con `{stopId, itinerary}` y el ETag nuevo. Orden de errores: 401, 404/403 del viaje, 404 si la propuesta no es de ese viaje (se busca por viaje y propuesta) o ya no le queda ninguna foto, 409 si no está PENDING (antes que el If-Match: aceptar dos veces es 409 aunque el ETag sea viejo), 428/412 y 422. `POST …/discard`: 204, solo PENDING → DISCARDED, sin If-Match ni tocar el itinerario. En `trips`, clase pública nueva `ItineraryStops.add(tripId, ifMatch, NewStop)`: construye el documento actual con la parada insertada y lo guarda con `ItineraryService.replace`, así que la autorización, la versión, el validador, los ids ajenos y `RoadRoutes.enqueueMissing` son los del PUT, sin copiarlos; los errores de la parada nueva se devuelven con el puntero del campo del cuerpo (`/name`, `/lat`, `/lng`, `/country`, `/dayStart`, `/dayEnd`, `/chapterId`; `/photoIds` si fallan las fotos) y los demás con el del documento. **Transacción:** `ingest` bloquea la fila de la propuesta (`FOR UPDATE`), llama a `ItineraryStops.add` y la marca ACCEPTED en la misma transacción; cualquier error (412, 422 o el 409 de `requireWritten` si otra petición se lleva un id a la vez) deshace las dos cosas. Si otro guardado confirma entre la comprobación de `If-Match` y el de aceptar, el `OptimisticLockingFailureException` se devuelve como el mismo 412 que un ETag viejo (lo captura `ItineraryStops.add`; `TripConflictHandler` no cubre el controlador de `ingest` y meterlo crearía un ciclo `trips`→`ingest`). **Colocación:** en el capítulo indicado o en el último (si el viaje no tiene, uno nuevo «Capítulo 1», `#c2410c`); dentro, antes de la primera parada que vino de una propuesta aceptada con `first_taken_at` posterior (changelog `6.4b`: `stop_proposal.stop_id`, `ON DELETE SET NULL`), y si no hay, al final. Día: con `start_date` y hora de la primera foto, el día relativo (fuera de 1..3650, como sin ellos); si no, el de la parada anterior (su `dayEnd` o `dayStart`) o 1; `dayEnd` de la última foto si cae en un día posterior. Llegada: la de la parada anterior o `car`, como el editor; si la nueva queda la primera del viaje, va sin llegada y la que era primera recibe `car`. País: el corregido, el de la propuesta o el de la parada anterior; si no hay, 422 en `/country`. Nombre y título: el corregido, el de la propuesta (cortado a 200) o «Parada sin nombre»; slug del nombre como el del viaje (`parada` si no sale nada), con `-2`, `-3`… si choca. Fotos: las de `photo_ids` que siguen existiendo en el viaje, en su orden, como las sube el editor (`/media/{id}/large`, ancho, alto, fecha de la hora de cámara), hasta 50 (el máximo por parada; las demás se quedan sin usar). Menores de 6.4a: el `catch` del trabajo solo marca FAILED si `created_at` del lote sigue siendo el de cuando empezó (otro POST entretanto lo deja PENDING); el GET y aceptar ignoran los ids de fotos borradas y no enseñan las propuestas PENDING sin ninguna foto (no se borran: las posiciones pueden tener huecos). Límite conocido: el poller de la cola es de un hilo, así que un lote con muchos grupos sin caché (1 petición por segundo a Nominatim) puede ocuparlo minutos y retrasar los demás trabajos, correos incluidos. Tests: `StopProposalDecisionApiTest` (aceptar con fotos, nombre y ETag nuevo; corregir y orden cronológico con `start_date`; 422 con punteros del cuerpo; 412 y 428 sin cambios; 401/403/404 de otro viaje; descartar y 409; fotos borradas; el `catch` con un lote pedido de nuevo) y dos reglas en `AuthorizationCoverageTest`. **Fotos retenidas:** `PhotoSweeper` ya no borra las fotos de una propuesta PENDING ni, de una ACCEPTED, las que no cupieron en la parada (columna `unplaced_photo_ids`, en el changelog `6.4b`) mientras su parada exista (`stop_id IS NOT NULL`); las que sí entraron las retiene la parada, y si se quitan en el editor o se borra la parada se barren como antes y liberan cuota. Las DISCARDED no retienen; índices GIN en `photo_ids` y `unplaced_photo_ids` para la consulta del barrido (`&&`) y al borrar el viaje todo cae en cascada como antes. `ingest` expone en su raíz `ProposalPhotos.retainedAmong(ids)` y `media` la usa junto a `trips.PhotoReferences`: la dependencia va de `media` a `ingest` porque quien sabe qué retiene una propuesta es `ingest`, y no crea ciclo (`ingest` depende de `trips`, `jobs` y `geocoding`, y lee la tabla `photo` por SQL sin usar clases de `media`). **Cuestión abierta para 6.5:** el tope de 50 fotos por parada al aceptar; la interfaz decidirá qué hacer con las sobrantes (ahora se quedan retenidas por la propuesta aceptada, sin estar en ninguna parada).
- **Menores de las revisiones de 6.3 y del cierre de sesión** (2026-12-18) El error de coordenadas fuera de rango ya no incluye las coordenadas; índice sobre `reverse_geocode_cache.created_at` (changelog `6.3b`); `PhotoGroupNamer` ya llamaba al geocodificador en secuencia (stream no paralelo), sin cambios; web: import sin usar en `SiteHeader`, indentación de «Seguir editando» y `settleSignOut` apaga `signingOut` si la navegación acaba fuera de la portada.
- **4.2 (decisiones)** (2026-12-18) Decisiones de Unai sobre 4.2. (c) Una cuenta que solo entra con Google (sin contraseña, con identidad de Google, no desactivada) que pide restablecer la contraseña no recibe token: recibe un correo «Tu cuenta de TripMap entra con Google» con un enlace a `/login` (propósito `SIGN_IN_WITH_GOOGLE` en el mismo trabajo `identity.email`, sin changelog ni cambio en `openapi.json`). La respuesta (202, como el resto del endpoint) es idéntica para cuenta con contraseña, solo Google e inexistente, y el límite por email sigue igual. (d) La exigencia de email verificado vale también para administradores: el código no exime a nadie y un test de integración lo fija (admin sin verificar, 403 `email-not-verified`). Además, para verificar el email hay que haber entrado en la cuenta en ese navegador (se mantiene).
- **4.2 (pantallas)** (2026-12-18) Web del correo transaccional según la maqueta aprobada por Unai (a1-a4, b1-b4, c1-c6, d1-d5, e1-e3). Rutas `/recuperar-contrasena`, `/restablecer` y `/verificar-email`, y «¿Olvidaste la contraseña?» en `/login`. **Token:** se lee al montar y se quita de la URL al momento (`history.replaceState`), así que no queda en el historial; `/restablecer` lo guarda solo en memoria (y al cambiar la contraseña limpia la sesión local, porque la API las revoca todas); `/verificar-email` lo guarda en `sessionStorage` (no en `next`) con caducidad de 1 h, y se borra al usarlo (204), al ser inválido (400) o al caducar. El `Caddyfile` no tiene `log`, así que hoy esa petición no se registra; si se activa el log, la primera `GET /verificar-email?token=` (como cualquier SPA) llevaría el token, y solo un redirect del servidor lo evitaría. **Verificar:** espera a `initAuth()` (la sesión ya renovada, con la cookie vigente) y manda `X-Requested-With: tripmap`; un `ref` evita el doble POST de StrictMode, que gastaría el token. 403 `verification-needs-session` lleva a `/login?next=/verificar-email` (con la sesión de otra cuenta, primero se sale de ella, o `/login` rebotaría de vuelta); al volver, reintento automático una sola vez con el mismo token, y si sigue en 403 se queda en c3 sin redirigir. Tras el 204 se relee `/me`. Un 400 `invalid-email-token` da c4 (con sesión, reenviar) o c4b (sin ella, entrar); como la API valida el token antes que la sesión, un enlace caducado sin sesión llega a c4b sin pasar por c3. **Tipos de problema:** `parseProblem` no leía `type`; nuevo `problemType` y `lib/emailVerification.ts` (lógica pura: resultados de verificar, restablecer y reenviar, token pendiente, contraseña). Desviación de la maqueta: la API responde **400, no 422**, a una contraseña nueva no válida; se distingue del token caducado por el `type` y se avisa también en cliente (10 a 128 caracteres). **Aviso en la app:** 403 `email-not-verified` al cambiar la visibilidad (diálogo de compartir, también al crear un enlace de un viaje privado) y al subir fotos; el store del editor gana el estado `tripStatus: 'unverified'`, y `uploadPhoto` devuelve `unverified` para parar el bucle y pintar el aviso una sola vez. «Reenviar correo» usa `POST /me/verify-email` con sus estados 202 (d3) y 429 (d4). **Franja d5** en «Mis viajes»: solo con la exigencia activa y la cuenta sin verificar; para saberlo `GET /me` expone `emailVerificationRequired` (única novedad de la API; `openapi.json` y `schema.d.ts` regenerados). **Correos:** `Mailer.send(to, MailMessage)`; nuevo `MailMessage` con asunto, HTML mínimo (marca en serif, botón, enlace en claro) y texto plano de la maqueta; el de restablecer pasa de «Restablece tu contraseña de TripMap» a «Cambia tu contraseña de TripMap». El envío sigue simulado y el log sigue sin escribir cuerpos ni el enlace (salvo `log-links`). El remitente «TripMap» queda para cuando haya proveedor y dominio. Tests: `emailVerification.test.ts`, `problem.test.ts` y `tripPatch.test.ts` (Vitest), `MailMessageTest` y los de `AccountEmailApiTest`, `MailerTest` y `AuthApiTest` ajustados (JUnit), y e2e `email.spec.ts` (olvidé la contraseña, restablecer ok, caducado y contraseña corta, verificar con sesión, sin sesión con reintento automático, caducado, franja) más el aviso de publicar en `share.spec.ts`. Los avisos al subir fotos (d2) los cubren la lógica pura y el mismo componente que el de publicar; sin e2e propio.
- **9.1** (2026-12-18) Fundamentos de Basalto 2. Tokens nuevos en `@theme` (`raised`, `raised-2`, `line`, `accent`, `error`, `warn`, `ok`) y foco global en anillo de acento. `Button` y `ButtonLink` (variantes `primary`, `secondary`, `ghost` y `danger`; tamaños 32, 40 y 48 px) sobre la función pura `buttonClasses` de `lib/buttonClass.ts`, con su test. `inputClass` y `Field` a 44 px, radio 4 y anillo de acento de 3 px; nuevo `textareaClass`. Botones de acción de auth, recuperar, restablecer, verificar, Mis viajes, Mi cuenta, Administración, editor y diálogos de compartir y duplicar migrados a `Button`, con un solo `primary` por vista; `text-red-300` y los hex de aviso y acento sustituidos por tokens; radios a 4 y 8 px en esas páginas. **Pendiente:** el visor, la portada (`HomePage`, `CatalogCard`, `CatalogCover`) y `SiteHeader` (`linkClass` y `buttonClass` siguen exportados para la cabecera y la portada) quedan para 9.2 y 9.6; las pestañas Editar/Vista previa de `StopForm` y la etiqueta de subir fotos siguen con `linkClass`.
- **9.2** (2026-12-18) Cabecera nueva de Basalto 2. `SiteHeader` de 56 px con fondo basalt y borde hairline, logo con trazo de ruta, navegación «Explorar» (`/#catalogo`) y «Mis viajes» con `aria-current` y línea de acento, y a la derecha «Entrar» y «Crear cuenta» (anónimo) o «Nuevo viaje» (`/mis-viajes?nuevo=1`, que abre el alta) y el botón de avatar con su menú (`HeaderMenu`: `menu`/`menuitem`, foco a la primera entrada, Escape, clic fuera y navegar lo cierran; teclas en `lib/menuKeys.ts`, ruta actual e inicial en `lib/headerNav.ts`, con tests). Mientras la sesión es `unknown` se reserva el hueco de la derecha. Móvil (< 640 px): solo «Entrar» y un menú de hamburguesa, o solo el avatar con Explorar y Nuevo viaje dentro; sin desbordar a 360 ni 390 px. El editor usa `SiteHeader` con `center` (ruta «Mis viajes › título» y chip de estado) y `actions` (Ver, Compartir, Guardar, único primario) y pierde su segunda cabecera; los errores de guardado pasan a una franja bajo la cabecera (`SaveFeedback`) y en móvil el chip es un punto con el texto solo para lectores. `inputClass` y `textareaClass` a `lib/fieldClass.ts`; `linkClass` y `buttonClass` eliminados (pestañas de `StopForm`, subir fotos y «Reintentar» de la portada migrados a `Button`). e2e: «Mi cuenta», «Administración» y «Salir» abren antes el menú del avatar; nuevo `e2e/header.spec.ts` (menú, teclado, Escape, hueco de sesión, 360 y 390 px) y dos pruebas de la cabecera del editor. **Pendiente:** la portada y el visor siguen con su estilo previo (9.6); «Entrar» es ghost también en móvil.
- **9.3** (2026-12-18) Diálogo común y estados de Basalto 2. `Dialog` sobre `<dialog>` nativo (`showModal`): título con `aria-labelledby`, descripción opcional con `aria-describedby`, cuerpo con desplazamiento, pie con un solo primario, botón de cerrar y Escape (sin `onClose` es una decisión obligada: ni X ni Escape), foco inicial en `data-autofocus` o en el primer elemento y devuelto al disparador al cerrar o desmontar; fondo `raised`, borde `line`, radio 8, velo atenuado, 600 px (560 px en confirmaciones) y `calc(100% - 2rem)` en móvil. Migrados `ShareDialog`, `DuplicateDialog` (ahora con el formulario enlazado al pie por `form=`) y los dos diálogos del editor (conflicto de guardado y salir sin guardar, `alertdialog`), sin cambiar textos; en compartir, «Cerrar» pasa a ser el único primario. `MessagePage` y `LoadingPage` llevan `SiteHeader`; `MessagePage` usa `Button`/`ButtonLink` y ofrece «Reintentar» (recarga) en los errores de carga de visor, viaje propio, enlace compartido y editor; `LoadingPage` y las listas de Mis viajes y Administración usan esqueleto (`Skeleton`, `SkeletonList`, `animate-pulse` con `motion-reduce:animate-none`). `Notice` (`ok`/`warn`/`error`, `alert` solo en error; clases y rol en `lib/noticeClass.ts` con test) en los avisos de compartir y duplicar. e2e: nuevo `e2e/states.spec.ts` (404 con cabecera y Reintentar) y la X del diálogo de compartir; los de duplicar y compartir se adaptan al nombre accesible nuevo. **Pendiente:** los textos nuevos de la maqueta de Estados («Esta página no está en el mapa», «Ver itinerarios», enlace compartido no válido) esperan el visto bueno de Unai y no se han aplicado; los avisos de esquina de 4 a 6 s (guardado, borrado con deshacer) y la franja de correo sin verificar; el esqueleto de la portada y el del visor (9.6); las confirmaciones en línea de Mis viajes, capítulos y paradas siguen en línea (9.4 y 9.7); el diálogo de nuevo viaje es 9.4; el `<dialog>` de la galería no se toca; en «Tienes cambios sin guardar» Escape y la X equivalen a «Seguir editando»; si el navegador cierra por su cuenta un diálogo obligatorio (Chrome, en la segunda Escape), `Dialog` lo reabre; no hay hoja inferior en móvil (la maqueta no la dibuja).
- **9.4** (2026-12-18) Mis viajes de Basalto 2. Lista en filas con miniatura, título (enlace extendido: toda la fila lleva al editor), chips de tipo y visibilidad y línea de datos (fecha de inicio si hay, paradas, última edición) en `TripsPage`; botones Editar (secundario) y Ver (terciario) desde 640 px y menú de fila con `HeaderMenu` (`menu`/`menuitem`: Editar y Ver solo en móvil, «Ver público» si el viaje es público, Borrar) que sustituye al «Borrar» en línea. Borrar abre un `Dialog` `alertdialog` con «Sí, borrar» en variante danger y el foco inicial en Cancelar; tras borrar el foco pasa al título de la página. Estado vacío con «Crear mi primer viaje» (único primario) y «Ver itinerarios» (`/#catalogo`). El alta es ahora un `Dialog` con el título y dos grupos de radios (`RadioCards`, `fieldset`/`legend`: «¿Qué es?» y «Visibilidad», con la explicación de cada opción), con el mismo POST de hoy y `?nuevo=1`, que lo abre; cada apertura empieza limpia. Lógica pura nueva en `lib/tripList.ts` (`visibilityTone`, `tripMeta`, `rowActions`, `KIND_OPTIONS`, `VISIBILITY_OPTIONS`) con su test. e2e: nuevo `e2e/trips.spec.ts` (menú con teclado y Escape, fila al editor, borrado con confirmación, vacío, diálogo de alta y 360/390 px); `auth.spec.ts` y `editor-flow.spec.ts` adaptados. **Pendiente:** la API no da portada ni mapa (la miniatura es siempre un marcador con trazo de ruta), ni días ni capítulos (la línea de datos no los muestra); los filtros Todos/Viajes/Plantillas, el subtítulo con el recuento y las tarjetas «Para empezar» con itinerarios del catálogo; las acciones Compartir, Duplicar y Exportar del menú de la maqueta no existen en esta página (viven en el editor); "Todavía sin paradas" para 0 paradas; PARA DECIDIR sin tocar: se mantiene «Plantilla» (la maqueta del diálogo también lo usa) y no se unifica en «Itinerario»; en el diálogo no hay validación del título en cliente (la hace la API, como hasta ahora).
- **9.5** (2026-12-18) Acceso, cuenta y administración de Basalto 2. Nuevo `AuthShell` (`components/AuthShell.tsx`) para entrar, crear cuenta, recuperar, restablecer (formulario, hecho y enlace caducado) y verificar el correo: columna de 400 px con el título serif y, desde 1024 px, una imagen estática del mapa de Islandia (`public/auth-mapa.jpg`, captura de la maqueta) como fondo CSS con degradado, sin MapLibre; en móvil una sola columna y el fondo ni se descarga. Campos de 44 px, primario `lg` de 48 px (único por vista), enlaces en color de acento. En «Entrar», con Google activo, su botón va antes del formulario con el separador «o con tu correo». Mismas llamadas, flujos y textos; el registro no se toca (sigue la misma lógica y el mismo flag). Mi cuenta en tarjetas: nueva «Datos de la cuenta» (email y chip Verificado o Sin verificar, de `/me`), «Descargar mis datos» y «Borrar mi cuenta» (la confirmación por email escrito se mantiene). Administración con dos `<table>` accesibles (`th scope`, nombre por `aria-labelledby`, columna de acciones con cabecera oculta) dentro de un contenedor con scroll horizontal propio (`relative` para que el `sr-only` no ensanche la página); chips de visibilidad, destacado, verificada y estado (`components/Chip.tsx`); Despublicar y Desactivar piden confirmación con `Dialog` `alertdialog` (foco en Cancelar), Reactivar no. `publishedTripLine` eliminada por no usarse. e2e: nuevo `e2e/access.spec.ts` (400 px con mapa a la izquierda en escritorio, una columna sin mapa ni petición de la imagen a 360 y 390 px en las seis pantallas), `admin.spec.ts` (confirmaciones, tablas con encabezados, scroll a 360 y 390 px) y `account.spec.ts` (datos y 360 y 390 px). **Pendiente / PARA DECIDIR sin aplicar:** los textos nuevos de la maqueta («Sigue donde lo dejaste», «Tu viaje, parada a parada, sobre el mapa», pie «Islandia · 30 paradas», «Continuar con Google», «Correo» en vez de «Email», «Guardar y entrar», «Correo verificado», «Reenviar el enlace»); la fila «Acceso» de Mi cuenta (la API no dice si hay contraseña o Google) y cambiar contraseña o nombre (no existen); el botón de Google en Crear cuenta (abriría otra vía de alta: no se toca); «¿Olvidaste la contraseña?» sigue bajo el campo y no a la derecha de su etiqueta; el buscador de cuentas, «Quitar de portada»/destacar y el recuento de la maqueta de Administración (sin API); sin paginación (sigue `size=100`); la «Chip» de Mis viajes sigue siendo la suya local (se unificará con `components/Chip.tsx` al tocar esa página).
- **9.6a** (2026-12-19) Portada de Basalto 2; el visor queda para **9.6b**. Hero a ancho completo con el mapa de Islandia como imagen estática (`auth-mapa.jpg` en escritorio, `home-mapa-movil.jpg` de la maqueta en móvil, con `<picture>`, dimensiones y degradado; sin MapLibre), titular y texto sin cambios, primario «Abrir {viaje}» (o «Ver los itinerarios» sin viajes hechos) y secundario «Crear mi viaje»; los tres pasos en una línea con colores de token. Catálogo con `CatalogCard` y `CatalogCover` rediseñados (radio 8, chip de tipo con `Chip`, título serif, cifras en mono, «Duplicar con mi fecha» como `Button`, hex sustituidos por tokens), tarjeta punteada «Crea el tuyo», estado de error con `Notice` y «Reintentar» (el hero se mantiene), vacío con aviso, esqueleto de carga (`HomeFallback`) y pie con la atribución del mapa. Lógica pura nueva en `lib/home.ts` (`catalogView`, `heroAction`) con su test. Mismas llamadas a la API. e2e en `e2e/catalog.spec.ts`: hero, tarjetas, vacío, esqueleto y 360 y 390 px. **Pendiente / PARA DECIDIR sin aplicar:** los filtros Todos/Viajes hechos/Itinerarios (la maqueta los dibuja pero su nota dice que salen; no se han hecho); la tarjeta flotante del visor sobre el hero (la API del catálogo no da capítulo ni parada, y la foto de `home-visor*.jpg` ya no se usa: los ficheros se borraron en 9.6b); los textos de la tarjeta «Empezar un viaje / En blanco o desde un itinerario. Se crea privado.» y «Viaje hecho» (se mantienen «Crea el tuyo…» y «Hecho»); el «Abrir Islandia» abreviado (se usa el título real).
- **9.6b** (2026-12-19) Visor de Basalto 2, restyle sin tocar el store, las rutas, los marcadores, `?stop=` ni el teclado. Nueva utilidad `map-plate` (fondo `plate` con la opacidad de `--plate-alpha`, borde `line`, radio 8) para el título, la barra de controles, el raíl, la leyenda, la portada del viaje y el tooltip; `plate` se queda para el editor. Tarjeta de parada y ficha de la vista general con `plate`/`raised`, borde `line` y radio 8; barra de controles en una placa con botones de 36 px (la columna de móvil sigue en 44) y estado activo en fondo, sin subrayado; Satélite/Mapa en sans, sin mono; el título pierde el rótulo «TripMap» (22 px, fechas en mono) y «Editar»/«Duplicar» pasan a su derecha (`TITLE_PLATE_HEIGHT` 106 a 70, con `layout.test.ts` y `layout.spec.ts` ajustados). «Siguiente» y «Empezar el viaje» con el color del capítulo, radio 4 y el texto que calcula `readableTextOn` (`lib/color.ts`, con test: `basalt` o `title` si llegan a 4,5; si no, negro o blanco), y la etiqueta sin opacidad para no perder AA. Hex y radios de 2 y 3 px sustituidos por tokens en las piezas del visor; las de color de capítulo siguen como datos. Borrados `public/home-visor.jpg` y `home-visor-movil.jpg` (sin referencias). e2e nuevo `e2e/visor.spec.ts` (Siguiente con contraste y destino, tarjeta, controles con nombre y tamaño, 360 y 390 px sin desbordar). **Pendiente / PARA DECIDIR sin aplicar:** el raíl sigue en 84 px (la maqueta lo sube a 92 con su padding y pide revisar `RAIL_HEIGHT`, `layout.test.ts` y el no solapamiento), con su estilo de pista y su colapso; las acciones «Vista general» dentro de la placa del título, las miniaturas de 44×30 y el pie «← → para moverte» junto a «Anterior» de la maqueta; el esqueleto de carga del visor (9.3); la hoja de móvil conserva su asa y su radio propio; la barra de escritorio queda en 46 px de alto, no 44 de botón más padding.
- **9.7** (2026-12-19) Editor de Basalto 2, sobre la rama de 9.6b (la CI está parada y 9.6b sin fusionar). Panel en esquema: `TripSummary` con el título serif, chips de tipo y visibilidad, recuento y el botón «Datos del viaje», que despliega el formulario de siempre (oculto, no desmontado, para no perder lo escrito); capítulos plegables (`ChapterForm` con botón `aria-expanded`/`aria-controls`, color, título y resumen «Días 1 a 3 · 2 paradas»; ⚠ si él o sus paradas tienen errores) con su estado en `ChapterList` (`useState`, solo de la vista) y la lógica pura en `lib/editorOutline.ts`; un capítulo con la parada seleccionada se ve siempre abierto y se marca con `aria-current` y borde de acento (sin efectos). Paradas en filas de 44 px con la abierta en acento; «Añadir parada» terciario; «Sugerir orden» terciario; «Añadir capítulo» secundario. Primera parada sin «Llegada en»: el modelo ya fuerza `arrivalMode` a null (`editor.ts`) y la API lo prohíbe en la primera (`arrival-mode-forbidden`), así que no se envía nada distinto de antes; el campo se llamaba «Modo de llegada» y pasa a «Llegada en», con la nota «La primera parada del viaje no tiene tramo de llegada.». Vacío (`EditorEmpty`): tres pasos y «Añadir capítulo» como único primario. Móvil (< 640 px): pestañas Lista/Mapa (`MobileTabs`, `tablist`/`tab`/`tabpanel`, flechas, Inicio y Fin con `lib/tabKeys.ts` sobre `menuKeys`); el estado `mobileTab` vive en el store del editor y «Mover en el mapa» pasa a la pestaña del mapa; el panel inactivo queda `invisible` y el mapa conserva su tamaño. El botón «Guardar datos del viaje» pasa a secundario (un solo primario por vista). Mismas llamadas, `ETag`/`If-Match` y diálogos; `api/` intacto. e2e en `e2e/editor.spec.ts` (plegar, activo, primera parada, datos plegados, vacío, pestañas a 360 y 390 px, Mover en el mapa) y `Modo de llegada` y el vacío adaptados en `editor-flow.spec.ts`. **Pendiente / PARA DECIDIR sin aplicar:** «Guardar datos del viaje» sigue como botón propio (la maqueta lo fusiona con Guardar: cambiaría el guardado, el PATCH y el PUT comparten versión); las miniaturas de arrastre y reordenar arrastrando (siguen Subir/Bajar); la parada a pantalla completa con «Hecho» en móvil (se edita en línea dentro de la pestaña Lista); «Subir fotos» y la propuesta de paradas del vacío (9.8); el buscador de lugares flotante sobre el mapa y los controles del mapa de la maqueta; las confirmaciones de borrar capítulo y parada siguen en línea; los capítulos empiezan todos abiertos (la maqueta abre uno cada vez); la fecha y los días del resumen.

- **9.8** (2026-12-20) Interfaz de revisión de propuestas de paradas sobre Basalto 2; con ella queda hecha **6.5**. Botón «Propuestas desde fotos» (`aria-pressed`) en la lista de capítulos y en el editor vacío que abre un panel lateral de 26 rem a la derecha del mapa (`ProposalsPanel`): desde `lg` en línea, entre 640 y 1024 px superpuesto al mapa y, en móvil, una tercera pestaña «Propuestas» (solo existe con el panel abierto; `editorTabs` en `lib/tabKeys.ts`, `tabpanel` que se oculta sin desmontarse y sin desbordar a 360 ni 390 px). Sin lote (404) ofrece «Analizar las fotos» (`POST stop-proposals`); en curso, aviso y sondeo cada 2 s con `setInterval` dentro del panel (se limpia al cambiar de estado o desmontar; no había un patrón de sondeo que reutilizar); fallo, aviso y «Volver a analizar»; error de lectura con «Reintentar»; listo sin propuestas, vacío. Cada tarjeta: miniatura de la primera foto (`/media/{id}/thumb`), nombre o «Lugar sin nombre», fecha y horas de cámara (partidas a mano, sin `Date`), nº de fotos y coordenadas. **Aceptar** (`POST …/accept` con el ETag del store) adopta el documento y la versión de la respuesta con `markSaved`, sin recargar, y selecciona la parada nueva; **Descartar** (204); **Corregir** despliega nombre, capítulo (por defecto el último) y primer y último día, y solo se envía lo cambiado; los 422 se reparten por JSON Pointer (`/name`, `/chapterId`, `/dayStart`, `/dayEnd` al campo; cualquier otro, `/country` incluido, como mensaje de la tarjeta). 409 o 404: se vuelve a leer el lote con un aviso. 412: diálogo «El itinerario ha cambiado» con una sola salida, «Recargar el itinerario» (`reloadSaved`), sin «Sobrescribir»; por el mismo motivo `SaveControls` ya no ofrece sobrescribir cuando no hay cambios propios (enviaría el borrador viejo sobre la versión nueva). **Tope de 50 fotos:** si la propuesta tiene más, la tarjeta lleva un `Notice` antes de aceptar («Solo entran 50 fotos en la parada; las otras N se quedan sin usar.», con el texto del encargo y no el «quedan guardadas» de la maqueta); la API no cambia. Estado en el store del editor (`proposals`, acciones `openProposals`, `requestProposals`, `refreshProposals`, `acceptProposal`, `discardProposal`), lógica pura en `lib/stopProposals.ts` y cliente en `api/stopProposals.ts` (fichero nuevo; `api/` del backend y `schema.d.ts` intactos, ya estaban al día). Un solo primario por vista: el de la cabecera es «Guardar», así que «Aceptar», «Guardar ahora» y «Analizar las fotos» son secundarios (la maqueta los dibuja primarios). Tests: `stopProposals.test.ts`, el bloque de propuestas de `editorStore.test.ts`, `editorTabs` en `tabKeys.test.ts` y `e2e/proposals.spec.ts` (análisis y sondeo, aceptar con `If-Match` y ETag nuevo, bloqueo con cambios sin guardar, descartar, 412, 409, 422, corregir y móvil a 360 y 390 px). **Pendiente / PARA DECIDIR sin aplicar:** la capa del mapa con las propuestas como círculos discontinuos `#8ecbff` y arrastrar el círculo para mover el punto (el encargo no lo incluía); «Aceptar las N» y «Descartar todas»; el campo de país en la corrección (un 422 en `/country` sale como mensaje de la tarjeta); «Subir fotos» desde el editor vacío; el texto de la maqueta «Hemos agrupado 148 fotos» (la API no da el total); las fotos sobrantes de una propuesta de más de 50 siguen retenidas por la propuesta aceptada.
- **6.5** (2026-12-20) Hecha con 9.8: la interfaz de revisión de propuestas (panel, aceptar, corregir, descartar, 412/409/422 y aviso de más de 50 fotos). Las decisiones de 6.5 que quedan abiertas están en el pendiente de 9.8.

- **10.1** (2026-12-21) Textos del rediseño. «Itinerario» sustituye a «Plantilla» en lo visible (tipo en Mis viajes y su radio, aviso de duplicar un viaje que no lo es, y los textos de error de la API `not-a-template`); identificadores, enums (`TEMPLATE`), rutas y datos no cambian. Textos de la maqueta aplicados: «Continuar con Google» (entrar); «Correo» en lugar de «Email» en etiquetas, avisos, franja de correo sin verificar, mensajes de la API de credenciales y cabecera de Administración; «Correo verificado», «Reenviar el enlace»; «Tu viaje, parada a parada, sobre el mapa» y el pie «Islandia · 30 paradas» (las 30 paradas del itinerario de Islandia sembrado) sobre el mapa de las pantallas de acceso; «Sigue donde lo dejaste» como subtítulo de «Entrar»; tarjeta «Empezar un viaje / En blanco o desde un itinerario. Se crea privado.» y chip «Viaje hecho». **Sin aplicar:** «Guardar y entrar» (el restablecer contraseña no inicia sesión al guardar; sería un cambio de flujo); el asunto y el cuerpo de los correos y las descripciones de OpenAPI siguen con «email» y «plantilla».
- **10.2** (2026-12-21) Un solo «Guardar» en el editor. Desaparece «Guardar datos del viaje»: lo escrito en «Datos del viaje» vive ahora en el store (`tripBase`, `tripValues`, `tripRevealErrors`) y el «Guardar» de la cabecera ejecuta `saveAll(itineraryApi, tripApi)`. La decisión de qué guardar y en qué orden es pura (`lib/saveAll.ts`, con `saveAll.test.ts`): solo datos, PATCH; solo itinerario, PUT; ambos, PATCH y luego PUT con la versión que devuelve el PATCH (`ETag` de su respuesta; la API ya la daba, `api/` intacto). Un error de validación en cualquiera de las partes cambiadas no guarda nada y enseña todos los errores (los del formulario, solo tras tocar el campo o al pulsar Guardar; si hay alguno, el formulario no se queda plegado). Si el PATCH falla no se lanza el PUT y el aviso lo dice; si el PUT falla tras el PATCH, `tripBase` ya es lo guardado (no se reenvía) y el mensaje es «Los datos del viaje se han guardado, pero el itinerario no.». El 412 del PATCH se trata como antes (relee el viaje, `tripRetryVersion`); el del PUT, con el diálogo de conflicto. El chip («Cambios sin guardar»), el botón y el aviso de salir cuentan los dos (`hasUnsaved`); `tripBase` hace también de «último estado del servidor» y sustituye al `current` de la página, con lo que `ShareDialog` ya no recibe `onTripChange`. **Desviaciones:** (1) tras un 412 del PATCH, el reintento que además guarda el itinerario envía el PUT con la versión con la que se cargó o guardó por última vez el itinerario (la versión del viaje es compartida: la que aceptó el PATCH incluye lo que guardó la otra persona), así que ese PUT da 412 siempre y el usuario ve el diálogo de conflicto; se acepta porque no hay forma limpia de saber si esa persona tocó el itinerario sin releerlo y compararlo, y adoptar la versión nueva pisaría sus cambios sin avisar; `tripRetryVersion` guarda la versión que sigue usando el PATCH y se limpia al guardar o recargar el itinerario; (2) desaparece el mensaje «Datos guardados.» del formulario (lo cubre el chip «Guardado»); (3) la visibilidad no va en este PATCH (se cambia al compartir). e2e en `editor.spec.ts`: el de «Guardar datos del viaje» se sustituye por cinco (formulario plegado sin botón propio, un clic con PATCH `If-Match: "1"` y PUT `If-Match: "2"`, solo datos sin PUT, título vacío sin guardar nada, salir con solo datos cambiados); la API simulada del editor gana el PATCH con versión compartida.
- **10.3a** (2026-12-21) Propuestas de paradas: acciones en bloque y país; la capa del mapa queda para **10.3b**. **Decisión: sin endpoint nuevo, desde el cliente** (`api/`, `openapi.json` y `schema.d.ts` intactos). Cada aceptar ya es atómico y devuelve el documento y el ETag nuevos, así que encadenarlos en secuencia (`acceptAllProposals` en el store, cada llamada con la versión de la anterior) no da 412 propios, y si una falla las anteriores ya están aceptadas y las demás siguen PENDING: no hay estado a medias que arreglar. Un endpoint en bloque habría exigido decidir qué hacer con un fallo a medias (todo o nada) y no aportaba nada que el cliente no consiga. **«Aceptar las N»** (N, en el botón) acepta todas las pendientes y se bloquea con cambios sin guardar, igual que «Aceptar» de una (`dirty`, guardado en curso): se guarda antes con «Guardar ahora» o «Guardar». Se para en la primera que no entra (422 en la tarjeta, 412 con el diálogo de recargar, 409 con el aviso de siempre) y dice «Se han aceptado K de N propuestas. Quedan M por revisar.». **«Descartar todas»** abre un `Dialog` `alertdialog` («Sí, descartar todas» en `danger`, foco inicial en «Cancelar», Escape cierra sin descartar) y llama a `discard` una vez por propuesta (204, sin `If-Match`); se para en el primer fallo; al acabar el foco pasa al título del panel (el botón ya no existe). Durante una acción en bloque (`proposals.bulk`) quedan bloqueadas las demás. **País:** campo «País» en la corrección, precargado con el de la propuesta, en mayúsculas y de dos letras; solo viaja si cambia (vacío = el servidor lo decide) y un 422 en `/country` se pinta en el campo (`aria-invalid` y descripción). Si la tarjeta no tiene la corrección abierta (aceptada con el botón normal o en bloque), el error de país sale como aviso de la tarjeta con «Pulsa Corregir para indicar el país.». Lógica pura en `lib/stopProposals.ts` (`bulkNotice`, `acceptAllLabel`, país en `buildCorrection`/`proposalErrors`) con sus tests; `acceptProposal` y `discardProposal` del store se apoyan ahora en `acceptOne`/`discardOne`, que devuelven el resultado para encadenarlos. e2e nuevos en `e2e/proposals.spec.ts`: aceptar las 3 con ETag encadenado, parada a medias, bloqueo con cambios sin guardar, descartar todas con Cancelar, Escape y confirmación, y país (precarga, 422 en el campo, no se envía si no cambia). Sin aplicar: el campo de país no valida el código en cliente (lo hace la API).
- **10.3b** (2026-12-21) Propuestas de paradas en el mapa del editor (variante A de la maqueta). Con el panel abierto, cada propuesta pendiente es un círculo `#8ecbff` de borde discontinuo en una capa `symbol` sobre el mapa; aceptar o descartar (también en bloque) la quita, y la parada aceptada sale como parada normal. **Borde discontinuo:** `circle` de MapLibre no tiene `dasharray`, y un `line` con `line-dasharray` sobre un polígono circular tendría el radio en metros y crecería con el zoom; se dibuja el anillo como imagen RGBA (`dashedRing` en `lib/proposalMap.ts`, píxel a píxel, sin DOM, con antialiasing) que se registra con `map.addImage` a `pixelRatio` 2. Un símbolo mide siempre lo mismo y da un área de arrastre de 40 px (cómoda con el dedo). La enfocada usa otra imagen (trazo más grueso y relleno más opaco). **Estado:** `proposals.focusedId` y `proposals.moved` en el store del editor, con las acciones `focusProposal` y `moveProposal`; el mapa y el panel solo se hablan por ahí. La tarjeta enfocada se resalta (`aria-current`, borde `#8ecbff`) y se lleva a la vista; un clic en la tarjeta o en el círculo enfoca. **Arrastre:** `mousedown`/`touchstart` en la capa con `preventDefault` (el mapa no hace pan) y `mousemove`/`touchmove` escriben `moveProposal` con las coordenadas redondeadas a 5 decimales; la tarjeta enseña las coordenadas nuevas y «movido en el mapa». **Corrección:** `StopProposalCorrection` ya admitía `lat` y `lng` (los dos juntos), así que `api/`, `openapi.json` y `schema.d.ts` no cambian; `acceptOne` añade el punto movido a la corrección de la tarjeta, también en «Aceptar las N». La API no guarda el punto antes de aceptar, así que mover no escribe nada hasta que se acepta. Al abrirse el panel con propuestas, el mapa se encuadra en ellas (pueden estar lejos del viaje). Lógica pura en `lib/proposalMap.ts` (`proposalPoints`, `proposalBounds`, `dashedRing`, `proposalLayers`) con `proposalMap.test.ts`, más tests en `editorStore.test.ts` y `stopProposals.test.ts`; e2e en `e2e/proposals-map.spec.ts` (círculo con panel abierto y cerrado, clic que selecciona la tarjeta, arrastre con ratón que envía `lat`/`lng` y descartar; solo escritorio, en móvil el mapa es otra pestaña). `data-proposal-circles` en el contenedor del mapa expone cuántos círculos hay (el canvas no se puede leer en el e2e). **Desviaciones / sin aplicar:** el arrastre táctil está implementado (`touchstart`/`touchmove`) pero sin e2e (Playwright no lo simula de forma fiable sobre un canvas); en móvil, un clic en el círculo enfoca la tarjeta pero no cambia a la pestaña Propuestas; no hay deshacer del movimiento (se corrige arrastrando otra vez); la corrección por formulario sigue sin campos de coordenadas, el arrastre es la única vía y no hay alternativa de teclado para mover el punto.
- **10.4a** (2026-12-21) Filtros Todos / Viajes hechos / Itinerarios en el catálogo de la portada. Patrón de `BasemapSwitcher`: `role="group"` «Filtrar por tipo» con tres botones `aria-pressed` (los radios no se usan en ningún otro sitio de selección de vista). Estado en la URL como `?tipo=hechos` o `?tipo=itinerarios` (sin parámetro o con un valor desconocido, «Todos»); cada cambio es una entrada de historial, así que atrás y adelante funcionan, y `#catalogo` se conserva. Filtra en cliente: el catálogo ya separa `journeys` y `templates`, sin cambios en la API. La ruta `/` no vuelve a pedir el catálogo al cambiar solo la query (`shouldRevalidate`). «Empezar un viaje» sale en todos los filtros (la maqueta no lo excluye). Estado vacío por filtro: «Todavía no hay viajes hechos publicados.» / «Todavía no hay itinerarios publicados.». Lógica pura en `lib/catalogFilter.ts` (`readFilter`, `writeFilter`, `applyFilter`, `emptyFilterText`) con su test. e2e en `e2e/catalog.spec.ts`: cambio de filtro y URL, enlace directo, atrás y adelante, teclado, vacíos, una sola petición y 360 y 390 px. Queda **10.4b** (el visor).

- **10.4b** (2026-12-21) Visor como la maqueta. **Raíl a 92 px** (`RAIL_HEIGHT`; la cámara deja 140 px abajo, la atribución sube a 124 y la leyenda a 136; `layout.test.ts` y `layout.spec.ts` ajustados; en móvil el raíl sigue en 44). **«Vista general»** pasa de la barra de controles a la placa del título (junto a «Editar»/«Duplicar»): un solo botón por breakpoint, con texto desde `wide` y solo icono por debajo (a 800 px la placa tocaba la tarjeta con el texto); en móvil sigue en la columna de iconos y en la portada, que no tiene placa de título, en la barra. Antes se llamaba «Todo el viaje»; el nombre accesible pasa a «Vista general» en todas partes. `MapView` recibe `renderTitle` para pasarle el encuadre del mapa. **Pie «← → para moverte»** junto a «Anterior» (`StopNav`), con la variante `keyboard` de Tailwind (`hover: hover` y `pointer: fine`), así que no sale en táctil; sustituye a `KeysHint` (se borra); el store conserva `seenHints`/`'keys'` aunque ya no se use. Las flechas mueven de parada (e2e). e2e en `visor.spec.ts`. **Corrección (2026-12-21):** las miniaturas de 44×30 **sí se aplicaron**, en el commit de arreglo `388069e`: son la tira de fotos del panel (`PhotoStrip`) y solo con ratón (variante `keyboard`, escritorio); en táctil siguen en 52×44 para no empeorar el toque. **No aplicado:** el estilo de pista y el colapso del raíl, que no están definidos en el doc del rediseño.
- **10.5a** (2026-12-21) API de Mis viajes: `GET /api/v1/trips` añade a cada `TripSummary` `days` (último día del itinerario, 0 sin paradas), `chapters`, la portada plana `coverSrc`/`coverWidth`/`coverHeight`/`coverFocus` (nulable; el mismo criterio que el catálogo, reutilizando `CatalogService.coverOf`: la primera foto apaisada de la parada con más fotos, o la primera que haya) y `trace` (`[lng, lat]` de las paradas en orden, como mucho 24 puntos repartidos por igual con el primero y el último, con el `trace` del catálogo). Elegí el trazo simplificado y no un bbox porque el bbox no dice la forma del recorrido y 24 pares son unos 500 bytes por viaje. Todos son opcionales en el contrato (`schema.d.ts` los trae con `?`), así que un cliente que no los conozca no se rompe. **Sin N+1:** días y capítulos son subconsultas de la misma consulta de la página (que ya llevaba el recuento de paradas) y las paradas de todos los viajes de la página, solo con id de viaje, posición, punto y fotos (sin relato), vienen en una única consulta `where trip_id in (...)`; la lista hace las mismas consultas (página, recuento y paradas) vengan 1 u 8 viajes (`TripListSummaryTest` lo comprueba con las estadísticas de Hibernate). **Desviaciones:** la lista es solo de viajes del dueño, así que `TripAccessPolicy` no interviene; las fotos no tienen miniatura (`thumbSrc` no existe en el modelo): la portada es el `src` de la foto, como en el catálogo. La UI no cambia (10.5b).
- **10.5b** (2026-12-21) Mis viajes completo en la web. **Miniatura de la fila** (`thumbOf`): la portada (`coverSrc`, con `coverFocus` como `object-position`, `alt=""`, `loading="lazy"` y ancho y alto); sin portada, un mini mapa SVG de 132×88 con el trazo (reutiliza `coverPath` de `lib/catalogCover.ts`, con margen de 14) y su punto de partida; sin trazo utilizable (vacío o un solo punto), el marcador de antes. Sin MapLibre por fila ni peticiones de imágenes de mapa. **Línea de datos:** fecha, días, paradas y capítulos, y última edición; con 0 paradas, «Todavía sin paradas» y sin días ni capítulos. **Filtros Todos / Viajes / Itinerarios:** mismo grupo con `aria-pressed` que la portada y mismo parámetro `?tipo=` (reutiliza `readFilter`/`writeFilter` de `lib/catalogFilter.ts`; los valores son los de la portada, así que «Viajes» es `?tipo=hechos`), una entrada de historial por cambio; solo salen con al menos un viaje. Subtítulo «N viajes · M itinerarios» (el tipo que no hay no se nombra) con la lista entera, no con el filtro. Estado vacío por filtro: «No tienes viajes…» / «No tienes itinerarios…». «Nuevo viaje» (`?nuevo=1`) ya no borra `tipo` de la URL. **«Para empezar»:** hasta 3 itinerarios del catálogo público (`CatalogCard` con «Duplicar con mi fecha», el flujo de `useDuplicate`) **con menos de 3 viajes** en total (lista vacía incluida), debajo del estado vacío o de la lista, sin depender del filtro; no se pide el catálogo con 3 o más y, si falla, no sale la sección. `useDuplicate` acepta un aviso `onDuplicated` para que Mis viajes recargue la lista (duplicar desde aquí navega a la misma ruta y antes el viaje nuevo no aparecía). Lógica pura en `lib/tripList.ts` (`tripMeta`, `countLabel`, `filterTrips`, `tripFilterEmptyText`, `starterEntries`, `thumbOf`) con tests. e2e en `e2e/trips.spec.ts`: las tres miniaturas, línea de datos, recuento, filtros con URL, atrás y enlace directo, vacío por filtro, «Para empezar» con 0, 2 y 3 viajes, fallo del catálogo, duplicar desde aquí y 360 y 390 px. **Desviaciones:** el mini mapa solo marca el inicio (`coverPath` no devuelve el final y no se tocó para no cambiar la portada).
- **10.6** (2026-12-21, PR #70) `POST /auth/password-reset/confirm` responde 200 con `AccessTokenResponse` y la cookie de refresh, con el mismo `SessionIssuer` que `/login` y después de revocar las sesiones anteriores. En la web, `startSession` (`lib/auth.ts`) la comparten entrar y restablecer. **Carrera corregida en la revisión:** un refresh de arranque tardío podía sacar de la sesión nueva; la página espera a `initAuth` antes de confirmar e `initAuth` solo pasa a anónimo si el estado sigue en `unknown`. **Desviación:** una cuenta desactivada recibe 400 de enlace no válido, no el 401 de `/login`.
- **10.7** (2026-12-21, PR #71) Correos, descripciones de OpenAPI y ProblemDetail dicen «correo» e «itinerario»; «viaje de tipo itinerario» donde se confundiría con el documento de `/itinerary`. Los identificadores no cambian. **Desviación:** al duplicar, «la plantilla de origen guardada» pasa a «recuerda de qué viaje se copió».
- **4.2 (SMTP)** (2026-12-23) Envío real por SMTP con `spring-boot-starter-mail` y Brevo; el dominio `unaibermudez.dev` está autenticado (DKIM y DMARC). `Mailer` manda si hay `spring.mail.host` y `tripmap.mail.from`; sin los dos, sigue simulado, y con uno solo la API no arranca. STARTTLS obligatorio y tiempos de espera de 10 s, porque la cola va en un solo hilo. El correo queda fuera de `/actuator/health`: un proveedor caído no puede tumbar el contenedor. Pasos en `deploy/README.md`. **Pendiente:** configurar la clave en producción, comprobar que llegan los correos y activar entonces `require-verified-email`.
- **4.6 (privacidad)** (2026-12-23) Política de privacidad en `/privacidad`, enlazada desde el pie de la portada y el registro. La pide el RGPD y también Google para publicar la pantalla de consentimiento. Describe lo que hace el código: si cambia lo que se guarda, un proveedor o un plazo, se cambia `PrivacyPage.tsx` con su fecha.
- **Itinerarios de inspiración** (2026-12-24) Cinco itinerarios nuevos en el catálogo (Patagonia, Oeste de Estados Unidos, Noruega, Australia y Namibia) y Dolomitas ampliado de 9 a 14 paradas, todos con textos, tramos de carretera y de 2 a 4 fotos por parada. Cada semilla la genera `web/scripts/export-<viaje>.ts` con el módulo común `seed.ts`. Las fotos son de Wikimedia Commons (CC0, dominio público, CC BY y CC BY-SA); sus créditos están en `web/src/data/photo-credits.json`, de donde salen los pies de foto y la página `/creditos`, enlazada desde el pie de la portada. Los ficheros no van en el repo: se suben al almacén como `photos/<uuid>/{large,thumb}.jpg`, con el UUID derivado del título en Commons. El changelog `11.1-recarga-dolomitas` borra el Dolomitas guardado para que `TripSeeder` lo vuelva a cargar; las copias de cada persona no se tocan. Uluru y Kata Tjuta van sin fotos de las formaciones: la web del parque pide un permiso para exhibirlas en público, aunque la licencia de Commons sea libre. **Antes de desplegar** hay que subir las fotos, o los itinerarios saldrán sin ellas.
- **Cinco itinerarios de inspiración más** (2026-12-25) Escocia en 9 días, Pirineos en 8, Marruecos en 10, Japón en 14 y Nueva Zelanda en 15: 86 paradas y 259 fotos. El catálogo queda con once plantillas. Siguen el mismo proceso que los anteriores: una semilla por viaje generada con `web/scripts/export-<viaje>.ts`, fotos de Wikimedia Commons con sus créditos en `photo-credits.json` y ficheros fuera del repo. Las semillas de los siete viajes que ya había no cambian. En Japón los tramos entre ciudades van en tren, y el de Wakayama a Tokushima, en ferry, así que no llevan trazado de carretera. No se usan fotos de zonas donde se pide no publicarlas o no hacerlas: el recinto del Okunoin más allá del puente Gobyo-bashi, en Koyasan, y el interior de la iglesia del lago Tekapo. **Antes de desplegar** hay que subir las fotos nuevas al almacén.
- **4.2 (cambio de proveedor)** (2026-12-28) De Brevo a Resend, porque Brevo reescribe los enlaces, también los que llevan token. El código no cambia: solo las variables `TRIPMAP_SMTP_*`, el DNS, `deploy/README.md` y la política de privacidad, que ahora dice que Resend guarda los correos 30 días en Estados Unidos. En producción desde el 2026-12-28: comprobado con el aviso de «entra con Google», que llega a la bandeja de entrada con el enlace intacto y sin píxel de seguimiento. **Pendiente:** probar un correo con token (la cuenta de prueba no tiene contraseña) y retirar Brevo y sus registros DNS.
- **4.5 (copias en B2, activadas)** (2026-12-28) Copias externas en Backblaze B2, región EU Central, y alarma de la copia local en marcha. Primera subida hecha y ensayo de restauración correcto. La retención baja de 6 meses a 7 diarias y 4 semanales, para que lo que alguien borre no se quede medio año en las copias; como cada una lleva los volcados de los 7 días anteriores, la política de privacidad dice unas 5 semanas y nombra a Backblaze.
- **4.6 (condiciones de uso)** (2026-12-28) Página `/condiciones`, enlazada desde el pie de la portada, el registro y el acceso con Google, que la primera vez crea la cuenta sin pasar por el registro. Los avisos de contenido van a `avisos@unaibermudez.dev`. Describe lo que hace el código: al borrar un itinerario, sus duplicados conservan los textos y pierden las fotos (`PhotoSweeper`). Avisar de una retirada, de un cambio importante o del cierre se hace a mano.
- **4.6 (correo verificado)** (2026-12-28) `require-verified-email` activo en `prod`: sin confirmar el correo no se publica ni se suben fotos. Las cuentas que ya había están verificadas. El registro se abre después, con `TRIPMAP_REGISTRATION_ENABLED=true` en el `.env` de la instancia.
- **11.1** (2026-12-28, PR #85) Carrusel de tarjetas, hoja de parada a media altura y completa, botones redondos y cámara que encuadra la parada con sus vecinas, por debajo de 768 px.
- **11.2** (2026-12-28, PR #86) Buscador flotante, chips de día y hoja del viaje para la portada y la vista general. **Corregido en la revisión:** en visores bajos la hoja tapaba el mapa y el buscador.
- **11.3** (2026-12-28, PR #87 y #88) Paradas numeradas, ruta en el color del capítulo y kilómetros de llegada; repaso de contraste, móviles pequeños, apaisado y viajes largos, y encuadre de los viajes pequeños al abrir. **Corregido en la revisión:** el mapa fallaba al cruzar los 768 px con capas sin crear. Los e2e del visor esperan 30 s en la primera aserción, porque SwiftShader bloquea el hilo al crear el contexto WebGL en la CI. **Pendiente:** con texto al 200 % las tarjetas recortan el nombre y el título; sin probar en un teléfono real.
- **12.1** (2026-12-28, PR #89) Mapa de escritorio con las capas del móvil: ruta entera en color, paradas numeradas, clic en la parada más cercana y tope de zoom 11 en la vista general.
- **12.2** (2026-12-28, PR #90) `StopDetail`, `TripOverview`, `SearchResults` y `DayChips` salen de los componentes del móvil, sin cambio visual.
- **12.3** (2026-12-28, PR #91) Panel izquierdo de 408 px (360 por debajo de 1140) con la portada, la vista general y la parada. La zona que se desplaza pasa de 334 a 715 px a 1440x900.
- **12.4** (2026-12-28, PR #93) Chips de día con flechas, menú y cuenta como en móvil, y fuera la cabecera del visor, el raíl y la leyenda. **Desviación:** el buscador del panel, previsto para 12.5, entra aquí. **Encontrado en la CI:** en el carrusel del móvil, un salto instantáneo con un desplazamiento suave en marcha dejaba la fila en otro sitio; era anterior y está corregido con su test.
- **12.5** (2026-12-28, PR #94) Botones redondos, píldora de zoom y panel plegable con una tarjeta de la parada. **Pendiente para un repaso:** al plegar, la cámara vuelve a su encuadre de golpe y deshace el zoom hecho a mano.
- **12.6** (2026-12-28, PR #92) «Copiar y editar» de principio a fin: abre la copia al crearla, sin cuenta enseña las fechas, y la intención se recupera al volver del login. `GET /auth/providers` dice si el registro está abierto. **Corregido en la revisión:** con la red lenta se podían crear dos copias. **Pendiente:** probarlo en producción con una cuenta real y con Google. El «Crear mi viaje» de la portada aún lleva al login con el registro cerrado; se resuelve en 12.7.
- **12.7** (2026-12-28, PR #96) Portada con miniaturas y el mapa del viaje elegido, sin MapLibre. Peso al entrar: de 7,0 a 0,87 MB en escritorio y de 4,6 a 0,55 MB en móvil. «Copiar y editar» desde la portada avisa de que el registro está cerrado.
- **12.8** (2026-12-28, PR #95) Trazado simplificado de cada viaje en el catálogo, y las miniaturas.
- **13.1** (2026-12-28, PR #97, #99 y #100) «Atrás» cierra la foto y después la hoja. **Encontrado en `main`:** al volver atrás, un `settle` atrasado del carrusel leía la posición vieja y elegía la parada anterior. Desde entonces solo eligen parada el arrastre horizontal, la rueda y las flechas.
- **13.2** (2026-12-28, PR #98) Miniatura mientras llega la foto, precarga de la siguiente, «Reintentar» y caché de un año para `/assets`. En `3g` sí se precarga: solo se excluyen el ahorro de datos, `2g` y `slow-2g`.
- **13.3** (2026-12-28, PR #101) Variantes de 800 y 1200 px. En producción, las 593 fotos públicas tienen la de 800. En móvil cada foto baja entre 44 y 96 KB con densidad 2, y entre 93 y 232 KB con densidad 3. **Pendiente:** el relleno no reintenta los fallos pasajeros de S3, y no se ha mirado su resultado en las fotos privadas.
- **13.4** (2026-12-29, PR #102) Foto en grande en móvil con sus gestos. **Corregido en la revisión:** al pasar con el teclado o el botón, una foto ampliada quedaba encima de la siguiente.
- **13.5** (2026-12-29, PR #103) Gestos de la hoja y «Cómo llegar». **Corregido en la revisión:** la hoja se quedaba a media altura si se soltaba el dedo fuera de la cabecera.
- **13.6** (2026-12-29, PR #104 y #107) Solo el botón de capas en el mapa del móvil, y «Centrar» cuando la persona mueve el mapa. **Corregido en la revisión:** `fitBounds` no cambia el padding de la cámara, así que en la vista general se compara con `map.getPadding()`. **En los tests:** `canvas.screenshot()` cambia el tamaño de la ventana y el mapa se reencuadra; se captura la página con recorte.
- **13.7** (2026-12-29, PR #105) Fecha real, kilómetros en coche por día, «Seguir en…» y aviso de sin conexión. Cada tramo cuenta el día en que empieza la parada de llegada; si falta la ruta de alguno, dice «al menos». El aviso solo sale si no responde nuestro propio servidor. **Pendiente:** sin evento `online` puede tardar hasta 60 s en quitarse.
- **13.8** (2026-12-29, PR #106) «Compartir» en la parada y en la vista general de los viajes e itinerarios públicos, con su vista previa y `canonical` en `/t/`. Los enlaces secretos no cambian. **Corregido en la revisión:** una query mal codificada daba 400 en vez de abrir el viaje.
- **M13, repaso** (2026-12-29, PR #108) Vista general con un botón principal y el resto en una fila desplazable. Si la persona ha movido el mapa, plegar el panel, cambiar el alto de la ventana o girar el móvil respetan su vista; esa marca y «Centrar» dicen siempre lo mismo. Queda corregido lo pendiente de 12.5. **Pendiente:** probar todo M13 en un teléfono real.
- **14.1** (2026-12-29, PR #112) Las tarjetas dejan de estar `inert`: el toque se decide con la que se ve centrada, y se asienta con `scrollend` donde existe. El `touchmove` no pasivo de la hoja solo se escucha cuando puede quedarse el gesto. **Pendiente:** probarlo en un iPhone, también la app en la pantalla de inicio con el acceso de Google y los enlaces del correo. Menor: si la tarjeta activa ya solo asoma tras deslizar, tocarla la abre en vez de seleccionarla.
- **14.2** (2026-12-29, PR #111) Los campos no pueden pasar del ancho del diálogo y la fecha pierde el aspecto nativo en iOS. **Pendiente:** la causa es una hipótesis, porque en Chromium no se desborda ningún diálogo; falta verlo en un iPhone.
- **14.3** (2026-12-29, PR #110) `lib/directions.ts` pasa a `lib/mapsLink.ts`.
- **15.1** (2026-12-29, PR #113) `username_claim` guarda los usernames actuales y los anteriores con una sola clave, así que las carreras las resuelve la base. **Desviaciones:** las mayúsculas se normalizan en vez de rechazarse, y si el correo del alta ya tenía cuenta, el username se aparta para ella: dejarlo libre delataría que el correo existe (ADR 0004).
- **15.2** (2026-12-29, PR #114) Lista pública, perfil y destacados. El autor sale en la vista pública y nunca en el enlace secreto. Un viaje sin paradas sale con el punto nulo, y las cifras del perfil cuentan también los itinerarios. **Corregido de la revisión de 15.1:** bloqueo de la cuenta al enlazar Google y nombres visibles que se veían vacíos.
- **15.3** (2026-12-29, PR #116) Un viaje hecho se copia sin fotos, descripciones, subtítulos ni relato; el título y el slug de cada parada salen de su nombre. Desaparece el 422 `not-a-template`. Un test falla si aparece una columna nueva sin decidir si se copia. **Corregido en la revisión:** guardar destacados y borrar la cuenta a la vez se interbloqueaban.
- **15.4** (2026-12-29, PR #115) Nombre y @usuario en el registro y en la primera entrada, «Editar perfil» y textos legales. **Desviaciones:** el límite de registro sube de 5 a 10 por hora e IP, y sin usuario «Mi cuenta» sigue abierta para exportar los datos o borrar la cuenta.
- **15.5** (2026-12-29, PR #117) Portada con el mapa del mundo en plano o globo. Con la CPU cuatro veces más lenta, el percentil 95 de fotograma queda entre 17 y 33 ms. **Desviación:** la portada pesa más, de 0,91 a 1,28 MB en escritorio y de 0,55 a 1,16 en móvil, porque carga MapLibre y la miniatura más pequeña que hay es de 480 px. **Pendiente:** una variante menor y probarla en un iPhone.
- **15.6** (2026-12-29, PR #118) Listado con tipo, filtro y autor, y «Copiar y editar» también en los viajes hechos. Las Condiciones ya no dicen que solo se copian itinerarios. **Corregido de 15.5:** las fotos del mapa no se pintaban hasta interactuar. **Desviación:** la tarjeta conserva el botón «Copiar y editar», que la maqueta no dibuja.
- **15.7** (2026-12-29, PR #120) Perfil en `/u/:username` con mapa fijo, cifras, destacados y viajes. **Desviación:** sin «Compartir perfil», que sale en la maqueta pero no en los criterios. Añadido el 2026-12-30 (PR #132). **En los tests:** capturar la página justo después de `setViewportSize` falla en la CI, sin gráfica; las capturas para revisar a mano se omiten allí.
- **15.8** (2026-12-29, PR #119) Islandia pasa a la cuenta de su autor, con el SQL aprobado antes. **Desviación:** la tabla `seed_handover` evita que el arranque la recree a nombre de `@tripmap` si su dueño la borra. **Pendiente:** sus fotos no tienen fila en `photo`, así que no salen en la exportación y sus ficheros se quedan al borrar el viaje o la cuenta. Volver a una imagen anterior a 15.8 con Islandia borrada la recrearía.
- **16.1** (2026-12-30, PR #121 y #125) Un solo concepto, «viaje»: `kind` sale del contrato y entra `idea`. **Desviaciones:** el distintivo no sale solo del autor, sino del autor y del tipo guardado, porque una base nueva crea Islandia como `@tripmap`; `trip.kind` se queda como dato interno, sin migración. Solo las ideas se copian con textos y fotos. «Copiar y editar» pasa a un menú.
- **16.2** (2026-12-30, PR #122) Editor por días. El modelo sigue exigiendo capítulos: la primera parada crea uno que no se ve mientras sea el único. **Desviaciones:** sin horas, porque el modelo no las tiene, y «Quitar capítulo» pasa a ser «Juntar con el anterior o el siguiente». **Corregido en la revisión:** un capítulo podía perderse sin «Deshacer», y deshacer podía dejar días que retrocedían.
- **16.3** (2026-12-30, PR #123) Guardado automático, con la cola en `autosave.ts` y lo que se puede enviar en `sendable.ts`. **Desviación:** un 412 al guardar los datos ya no se reintenta solo. **Corregido en la revisión:** deshacer durante un guardado dejaba el viaje sin poder guardarse, o se perdía al salir.
- **16.4** (2026-12-30, PR #124) «Nuevo viaje» abre el editor y reutiliza el viaje sin estrenar, que no sale en «Mis viajes». PUT y PATCH caducan a los 15 s. **Desviación:** la API cambia un poco: el slug por defecto se rehace al dejar de ser privado. **Límite:** publicado sin título, vuelto a privado, titulado y publicado otra vez, el primer enlace se rompe.
- **16.5 y 16.6** (2026-12-30, PR #125) Propuestas desde fotos con el viaje vacío y con cambios pendientes, y «Copiar enlace» con lo demás en «Opciones». **Corregido en la revisión:** si fallaba crear el enlace, el viaje dejaba de ser privado sin decirlo; ahora se crea antes el enlace.
- **Retoques de M16** (2026-12-30, PR #126) Estado del guardado más corto en móvil, mensajes de validación con mayúscula y punto, y «Nuevo viaje» útil desde un viaje sin estrenar. Si se corta la red al cambiar la visibilidad, se relee el viaje y, mientras no se sepa, no se afirma nada. **Pendiente, menor:** con un conflicto a la vez, «Compartir» sigue pidiendo que se vuelva a elegir; y sin comprobar, si el servidor aún procesa el cambio al releer, se enseñaría la visibilidad anterior.
- **Menores del visor** (2026-12-30, PR #127) Historial al volver a la portada con la hoja abierta, «Seguir en…» al recargar en la primera parada, nombres de las tarjetas con la letra al 200 %, tarjeta activa que solo asoma, zona del autor y autor con enlace en el mapa de la portada en móvil. **Pendiente, menor:** al 200 % el botón de cuenta se sale 6 px por arriba.
- **20.1** (2026-12-30, PR #128) Elegido en maqueta y programado: base cálida discreta, fecha escrita, de dónde se viene y, en puntos, la ruta por recorrer. **Desviaciones:** la fecha y los km salen también en la lista de paradas, y la cabecera de la primera parada ya no dice «Aquí empieza el viaje». **Límites:** donde la ida y la vuelta comparten carretera, la línea continua tapa los puntos; los correos de la API conservan sus colores.
- **20.4 y menores de móvil** (2026-12-30, PR #129) «Cómo está hecho» en el pie de la portada, con enlace al README. La vista general reserva sitio a los créditos del mapa y el botón de cuenta encaja con la letra al 200 %, lo que cierra el pendiente del PR #127. **Sin comprobar:** `cameraPadding` no suma `safe-area-inset-bottom`, así que en un iPhone, como app de inicio o apaisado, los créditos podrían pisar la parada más al sur.
- **20.2** (2026-12-30, PR #130) Opción A de la maqueta: el mapa manda mientras se va y la foto crece en el panel al llegar. **Desviaciones:** la banda de capítulo va bajo las miniaturas; en móvil la tarjeta no se ensancha y en ventanas bajas crece menos; un toque de camino solo termina la llegada. **Corregido en la revisión:** en móvil, los créditos tapaban el nombre de la parada con foto vertical. **Pendiente, menor:** salto visual al arrastrar la hoja muy abajo y soltarla.
- **20.3** (2026-12-30, PR #131) Final con el trazado dibujándose, la última foto que haya, «Compartir el viaje» (solo si es público) y «Contar el tuyo» (oculto sin cuenta hasta abrir el registro). **Desviaciones:** en móvil «Ver el viaje entero» queda a la vista en la última parada; tocar el mapa con el cierre puesto lleva a la vista general; la flecha derecha en la última parada abre el final; cambiar de mapa a mitad del dibujo lo termina. **Corregido en la revisión:** elegir la última parada en el buscador no salía del final. **Pendiente, menor:** ~~con el panel plegado, «siguiente» en la última parada lleva a la vista general y no al final~~ (2026-12-31: según el código ya abre el final; sin probar en el navegador); sin e2e de un viaje privado ni del cambio de mapa a mitad del dibujo. **En los tests:** `recenter.spec.ts:142` falla a veces en móvil con gráfica por un parpadeo de 1 px en la tarjeta vecina (2 de 10 en `main`, 6 de 10 en la rama), sin causa encontrada; y `runFor` pinta cada fotograma, que sin gráfica agota el tiempo: mejor `fastForward`.
- **Compartir perfil** (2026-12-30, PR #132) Con el diálogo del sistema o copiando el enlace. **Desviación:** si no se puede copiar, el enlace a mano sale bajo los botones y sin «Cerrar», a diferencia del visor.
- **Cuotas y borrado de cuenta** (2026-12-30, PR #133) Crear un viaje o subir una foto mientras se borraba la cuenta se interbloqueaba y daba un 500. `QuotaService.reserve` bloquea antes la fila de `app_user` y responde 401 si la cuenta ya no existe. **Pendiente, sin reproducir:** lo mismo al borrar un viaje a la vez que la cuenta y en `PhotoSweeper`.
- **E2e de la llegada** (2026-12-30, PR #134 y #135) Agotaban el minuto en la CI sin gráfica, porque `runFor` pinta cada fotograma del mapa. Con `fastForward` bajan de unos 17 s a menos de 2, con las mismas comprobaciones.
- **Aviso de la CSP en la portada** (2026-12-31, PR #136) Zod 4 prueba `Function("")` al crear el primer esquema y la CSP lo bloqueaba. Se importa siempre desde `web/src/lib/zod.ts`, con `jitless`, y un e2e lo comprueba con la CSP del Caddyfile. **Pendiente, menor:** nada impide un import directo de `zod` que se salte el ajuste.
- **17.1** (2026-12-31, PR #137) Cada `/media` consulta en la base si se puede ver la foto. La sesión llega en la cookie `tripmap_media` y los enlaces secretos firman cada foto con `?link=` (ADR 0010). En local, la mediana de una foto pública pasa de 0,82 a 2,27 ms. **Desviaciones:** la caché de las públicas baja de un año a 7 días, y colocar una foto ajena que no se puede ver da un 422. **Corregido en la revisión:** una foto sin fila retirada de su viaje la podía recuperar cualquiera con su dirección; ahora solo la coloca un administrador. **Límites:** lo ya descargado sigue en el navegador, y en una copia no se puede deshacer el quitar una foto si la idea original ya no es pública.
- **19.1** (2026-12-31, PR #138 la API y #140 la web) Un viaje borrado pasa 30 días en la papelera y vuelve siempre privado y sin enlaces, también con «Deshacer». Todo bloquea primero la cuenta y luego el viaje, lo que cierra el interbloqueo pendiente del PR #133 al borrar un viaje a la vez que la cuenta. **Decisiones:** los viajes de la papelera cuentan para el límite, el slug queda reservado hasta la purga y lo que borra un administrador va a la papelera del dueño. **Límites:** nadie puede recuperar por la API una idea de semilla borrada por un administrador, y volver a una versión anterior hace reaparecer, privados, los viajes de la papelera. **Corregido en la revisión:** un fallo de red al deshacer dejaba el botón sin responder.
- **Fotos entre viajes** (2026-12-31, PR #139 y #141) Borrar del todo un viaje eliminaba una foto suya aunque la usara otro. Además, quien podía ver una foto ajena podía colocarla en su viaje por la API; ahora solo la coloca quien la subió, o en el viaje al que se subió (ADR 0010). El `PUT` y la limpieza de fotos ya no se cruzan. **Pendiente, menor:** las llamadas a S3 no tienen tiempo máximo (`MediaConfig.java`), y si S3 falla a mitad de borrar una foto que se recoloca a la vez, queda rota.
- **19.2** (2026-12-31, ADR 0011 en el PR #142) Servidor MCP completo y apagado en producción (`TRIPMAP_MCP_ENABLED`). Conexiones y tokens (PR #143), alta de Claude, Claude Code y ChatGPT y consentimiento (#144), lectura (#145), pantallas con los textos legales (#146), crear y editar (#147), publicar, compartir y borrar (#148), y copia previa con «Restaurar» en el editor (#149 la API y #150 la web). **Medido:** unos 5 MB más de memoria encendido. **Decisiones:** la copia no se sustituye durante 7 días y caduca a los 30, y restaurar intercambia las dos versiones, así que se puede deshacer. **Desviaciones:** sin historial de actividad, solo el último uso; con MCP apagado, quien tenga conexiones aún puede desconectarlas y quien tenga una copia puede restaurarla; restaura quien puede editar, también un administrador; el menú no nombra al asistente, porque tras restaurar la copia es la suya. **Límites:** los límites diarios se rellenan poco a poco, así que en las primeras 24 horas cabe casi el doble; los enlaces sin revocar vuelven a abrir cuando el viaje deja de ser privado. **Pendiente:** probarlo con Claude y ChatGPT reales. **Menores:** faltan tests del aviso «puede que sí se hiciera» (`SaveControls.tsx`) y de que el recuento de subidas baje (`PhotosField.tsx`), y ese aviso puede contradecirse tras un reintento con éxito (`unsureRestoreVersion` en `editorStore.ts`).
- **Retirada firme** (2027-01-01, PR #151 y #152) Retirar un viaje desde `/admin` deja una marca: no sale de privado, ni por la web ni por el asistente, hasta que un administrador pulsa «Permitir publicar», que no lo publica. Una copia hecha por el dueño hereda la marca. Sustituye lo documentado en 4.4, donde el dueño podía republicar. **Desviación:** «Despublicar» pasa a llamarse «Retirar» en la web; la ruta `/unpublish` no cambia. **Límites:** ni los viajes retirados antes ni las copias anteriores a la retirada se marcan, y uno que esté en la papelera no sale en `/admin` hasta que se recupere. **Pendiente, menor:** el orden de los retirados no desempata por `id` y podría dejar uno fuera con más de 100, el GET del itinerario no tiene tiempo máximo al resolver un conflicto, y el e2e del plazo de «Compartir» va justo de margen.
