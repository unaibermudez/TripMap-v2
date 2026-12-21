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

Hay dos formas de trabajar, y cada una tiene sus pasos:

- **Sesión normal, con el autor delante.** Tienen que pasar
  `cd api && ./mvnw verify` y `cd web && npm run typecheck && npm run test`.
  Después, marca el slice en la bitácora de `docs/PLAN.md` con su fecha y sus
  desviaciones, resume brevemente y **para**: el siguiente slice no se empieza
  hasta que el autor lo pida. **No hagas commits salvo petición expresa.**
- **Con el orquestador `/cto`** (decidido por el autor el 2026-12-17). Mandan
  `.claude/skills/cto` y `.claude/agents/`: cada `dev` pasa solo los tests de lo
  que toca, hace commit, sube su rama y abre el PR, sin tocar la bitácora; la
  suite completa la pasa la CI; el PR se fusiona con rebase, con la CI en verde y
  la revisión aprobada, y la bitácora la escribe el CTO al cierre.
  Lo demás de este fichero vale igual.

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

`api/openapi.json` lo regenera `OpenApiContractTest` (también dentro de
`./mvnw verify`); se versiona y la CI falla si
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

## Reglas por zona

Se cargan solas al trabajar en cada carpeta. Si revisas sin abrir los ficheros
(con `git diff` o `git show`), léelas a mano:

- [.claude/rules/api.md](.claude/rules/api.md): módulos, Liquibase, errores y
  tests de integración.
- [.claude/rules/web.md](.claude/rules/web.md): estado central, TypeScript
  estricto y mapa.

## Reglas comunes

- Nada de abstracciones especulativas. Si algo se usa una sola vez, no lo
  generalices.
- Comentarios solo donde el porqué no sea evidente.
- Código e identificadores en inglés; comentarios, docs, ADR y commits en
  castellano.
- **Un commit por slice**, en castellano y con Conventional Commits
  (`feat(api): añade …`, `chore(deploy): …`).
