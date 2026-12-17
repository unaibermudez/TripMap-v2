# TripMap v2

Aplicación para contar viajes en un mapa con su línea de tiempo, ahora con
cuentas, viajes guardados, editor, compartición y un catálogo de viajes hechos
e itinerarios plantilla. Es la continuación de TripMap (repo `TripMap`, sitio
estático), que sigue publicado tal cual.

El plan completo, con los hitos, los slices y la bitácora, está en
[docs/PLAN.md](docs/PLAN.md). Léelo antes de tocar nada: dice cuál es el
siguiente slice. Las decisiones de arquitectura escritas, en
[docs/adr/](docs/adr/README.md).

## Al terminar cada slice

```
cd api && ./mvnw verify
cd web && npm run typecheck && npm run test
```

Las dos tienen que pasar (la de `web/`, cuando exista). Después: marcar el
slice en la bitácora de `docs/PLAN.md` con su fecha y sus desviaciones,
resumir brevemente y **parar**. No se empieza el siguiente slice hasta que el
autor lo pida. **No hacer commits salvo petición expresa.**

**Excepción: el orquestador `/cto`** (decidido por el autor el 2026-12-17). Cuando
la sesión la dirige la skill `.claude/skills/cto`, sus subagentes
(`.claude/agents/`: `dev`, `reviewer` e `integrator`) hacen commit, suben su rama,
abren el PR y lo fusionan con rebase con la CI en verde y la revisión aprobada, y
siguen con la siguiente tarea sin esperar. Lo demás de este fichero vale igual.

## Estructura

| Carpeta | Qué hay |
| --- | --- |
| `api/` | Spring Boot 4 con Java 25 y Maven (`./mvnw`) |
| `web/` | SPA con Vite, React Router y Tailwind |
| `deploy/` | Terraform, compose de producción y Caddyfile |
| `contract-fixtures/` | Casos JSON del itinerario que pasan en JUnit y en Vitest |
| `docs/` | `PLAN.md` y las ADR |

## Comandos

| Comando | Dónde | Qué hace |
| --- | --- | --- |
| `./mvnw verify` | `api/` | Compila, tests unitarios y de integración, verificación de módulos |
| `./mvnw spring-boot:run` | `api/` | Arranca la API en el 8080 (necesita PostgreSQL con PostGIS) |
| `./mvnw spring-boot:test-run` | `api/` | Arranca la API con PostGIS en un contenedor de Testcontainers |
| `npm run typecheck` | `web/` | `tsc --noEmit` |
| `npm run test` | `web/` | Vitest, una pasada |
| `npm run api:types` | `web/` | Regenera `src/api/schema.d.ts` desde `api/openapi.json` |
| `npm run test:e2e` | `web/` | Playwright contra el build, con la API simulada |
| `docker build -t tripmap-app:local .` | raíz | Imagen de producción (SPA dentro del jar); se prueba con deploy/compose.local.yml |

`api/openapi.json` lo regenera `./mvnw verify`; se versiona y la CI falla si
difiere. Si cambia, `npm run api:types` y se versiona también el `schema.d.ts`.

Para ver el visor con la API real: `npm run build` en `web/` y, en `api/`,
`TRIPMAP_WEB_DIST=../web/dist ./mvnw spring-boot:test-run`
(o `-Dspring-boot.run.arguments=--tripmap.web.dist=../web/dist`). Sin esa
variable Spring sirve `classpath:/static/`, que en producción trae el jar.

`./mvnw` necesita `JAVA_HOME` apuntando a un JDK 25.

## Decisiones cerradas

No las cuestiones ni las cambies; el detalle y el porqué de cada una están en
la sección 2 de [docs/PLAN.md](docs/PLAN.md).

- **Stack:** Spring Boot 4.x, Java 25, PostgreSQL con PostGIS, Liquibase,
  Spring Modulith. SPA con Vite, React Router, Tailwind y MapLibre, servida
  por el propio jar. Sin Astro.
- **El itinerario se edita como documento:** `GET/PUT` con `ETag`/`If-Match`.
  Los tramos son la llegada de cada parada.
- **Fechas relativas:** días 1, 2... y `start_date` opcional.
- **Sesión propia:** JWT RS256 en memoria y refresh en cookie `HttpOnly`;
  acceso con Google por OIDC que acaba en la misma sesión.
- **Autorización en una sola `TripAccessPolicy`:** 404 si no puedes leer,
  403 si puedes leer pero no editar.
- **Contrato tipado:** `api/openapi.json` generado y versionado; los tipos de
  `web/` salen de él.
- **Cola de trabajos en Postgres**, sin broker.
- **Despliegue en AWS:** EC2 `t4g.small` (ARM) con Docker Compose, Terraform,
  ECR y SSM; fotos en S3; copias en Backblaze B2. Toda imagen tiene que
  publicar arm64.

## Backend

- **Monolito modular por funcionalidad** bajo `com.unaibermudez.tripmap`:
  `identity`, `trips`, `sharing`, `catalog`, `media`, `ingest`, `routing`,
  `geocoding`, `jobs` y `platform`. Un paquete se crea en el slice que lo
  necesita, no antes. `platform` es infraestructura común y el único módulo
  abierto.
- **`ModularityTest` verifica las fronteras.** Un módulo solo usa de otro lo
  que está en su paquete raíz; lo de los subpaquetes es interno. Si el test
  falla, se arregla la dependencia, no el test.
- **Liquibase:** un changelog por slice en su propio fichero, incluido desde
  el maestro. Un changelog ya aplicado no se edita nunca: se añade otro.
- **Errores con ProblemDetail** (RFC 9457). Los de validación llevan un JSON
  Pointer por regla incumplida.
- **Tests de integración con Testcontainers** contra la imagen PostGIS
  propia, nunca contra H2 ni una base en memoria.
- **Un commit por slice**, en castellano y con Conventional Commits
  (`feat(api): añade …`, `chore(deploy): …`).

## Frontend (reglas que vienen de la v1)

Existe **un único estado central** en el visor (Zustand, un store por viaje
en un contexto). El mapa, la timeline y el panel leen de él y escriben en él;
**nunca se comunican entre sí directamente ni se sincronizan con efectos
cruzados**. Si te encuentras escribiendo un `useEffect` que sincroniza dos
componentes, para: la respuesta está en el store.

- TypeScript estricto. **Prohibido `any`.** `noUncheckedIndexedAccess`
  activado: trátalo, no lo silencies con `!`.
- Toda la lógica pura vive en `src/lib`, se testea sin DOM y tiene tests con
  Vitest, junto al fichero que prueban (`route.ts` → `route.test.ts`).
- Los componentes React **solo** renderizan y disparan acciones del store.
- La ruta no se dibuja a mano: spline por tramo, arco de gran círculo para
  avión, tren y barco, y carretera real cuando existe. Los extremos se fuerzan
  a la coordenada exacta de la parada.
- Marcadores como GeoJSON source; **nunca** `maplibregl.Marker` de DOM.
- La timeline usa escala uniforme por índice, no proporcional al tiempo.
- `?stop=<id>` en la URL, con el id y nunca el índice.

## Reglas comunes

- Nada de abstracciones especulativas. Si algo se usa una sola vez, no lo
  generalices.
- Comentarios solo donde el porqué no sea evidente.
- Código e identificadores en inglés; comentarios, docs, ADR y commits en
  castellano.
