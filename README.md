# TripMap v2

Viajes contados en un mapa con su línea de tiempo. Es la continuación de [TripMap](https://github.com/unaibermudez/TripMap), un sitio estático: esta versión añade cuentas, un editor para crear los viajes desde la interfaz, enlaces para compartirlos y un catálogo de viajes hechos e itinerarios plantilla, con un backend en Spring Boot, PostgreSQL y PostGIS.

En producción: https://tripmap.unaibermudez.dev (el viaje de ejemplo es [Islandia 2026](https://tripmap.unaibermudez.dev/t/islandia-2026)).

![Visor de TripMap con el viaje a Islandia: mapa de satélite, ruta, línea de tiempo y ficha de la parada](docs/img/visor.jpg)

El plan, los hitos y la bitácora de lo hecho están en [docs/PLAN.md](docs/PLAN.md). Las decisiones de arquitectura, en [docs/adr/](docs/adr/README.md).

## Qué hay hecho

Según la bitácora del plan:

- **Visor** del viaje con mapa (MapLibre, vista de mapa y de satélite), línea de tiempo por capítulos y paradas, ruta con spline, arco de gran círculo o carretera real, y estado en la URL (`?stop=`).
- **Cuentas:** registro y acceso con email y contraseña (Argon2id) o con Google (OIDC con PKCE), sesión con JWT de acceso y refresh en cookie `HttpOnly`, borrado y exportación de la cuenta, y administración mínima.
- **Editor** del itinerario como documento (`ETag` e `If-Match`), con validación en cliente y servidor, buscador de lugares y colocación de paradas en el mapa.
- **Compartición:** enlaces con token guardado como hash y revocación inmediata.
- **Catálogo** en la portada con viajes hechos e itinerarios plantilla, y duplicar una plantilla como punto de partida.
- **Fotos** en S3, con variantes webp sin EXIF, y propuestas de paradas a partir de las fotos (agrupado por posición y hora, y geocodificación inversa).
- **Rutas por carretera** calculadas en el servidor a través de la cola de trabajos.
- **Copia nocturna** de la base de datos, con una copia externa cifrada en Backblaze B2 y un aviso si alguna no llega.
- **Correo** con Resend: verificación de la dirección y recuperación de contraseña. En producción hay que verificar el correo para publicar un viaje o subir fotos.
- Rediseño visual «Basalto 2» en toda la interfaz (hito M9).

Pendiente: abrir el registro. Está cerrado en producción hasta probar el alta completa; el catálogo se puede ver sin cuenta.

## Arquitectura

### En ejecución

```mermaid
flowchart LR
    subgraph Cliente
        B["Navegador<br/>SPA: Vite, React, MapLibre"]
    end
    B -->|HTTPS| C["Caddy<br/>TLS automático"]
    B -.->|teselas| T["CARTO / OpenStreetMap<br/>Esri World Imagery"]

    subgraph EC2["EC2 t4g.small con Docker Compose"]
        C --> APP
        subgraph APP["Monolito Spring Boot 4 (Java 25)"]
            direction TB
            SPA["SPA estática y API /api/v1"]
            subgraph MOD["Módulos de Spring Modulith"]
                direction LR
                identity
                trips
                sharing
                catalog
                media
                ingest
                routing
                geocoding
                jobs
                platform
            end
            SPA --> MOD
        end
        APP --> PG[("PostgreSQL + PostGIS<br/>datos y cola de trabajos")]
    end

    APP --> S3[("S3<br/>fotos")]
    PG -.->|"pg_dump nocturno + restic"| B2[("Backblaze B2<br/>copias")]
    S3 -.->|"URLs firmadas"| B

    APP -->|"OIDC con PKCE"| G["Google"]
    APP -->|"correo, SMTP"| R["Resend"]
    APP -.->|"rutas, desde la cola, 1 req/s"| O["OSRM público"]
    APP -.->|"geocodificación, 1 req/s y caché"| N["Nominatim público"]
```

El navegador solo habla con Caddy. La SPA y la API salen del mismo jar, así que no hay CORS y la cookie de refresh puede ser `SameSite=Strict`. La cola de trabajos es una tabla de Postgres (`FOR UPDATE SKIP LOCKED`): los trabajos se encolan en la misma transacción que el cambio que los origina. OSRM y Nominatim son servicios públicos; si fallan, el tramo se dibuja con el spline. El correo sale por SMTP a través de Resend; en local solo se escribe en el log.

### Despliegue

```mermaid
flowchart LR
    DEV["Push a main"] --> CI["GitHub Actions<br/>CI: mvnw verify, Vitest, Playwright"]
    CI -->|"en verde"| BUILD["Build de la imagen arm64<br/>runner ubuntu-24.04-arm"]
    BUILD -->|"OIDC, sin claves guardadas"| ECR[("Amazon ECR")]
    BUILD -->|"SSM Run Command"| EC2["EC2 t4g.small<br/>sin SSH"]
    ECR -->|"docker pull"| EC2
    TF["Terraform<br/>deploy/terraform"] -.->|"crea"| EC2
    TF -.->|"crea"| ECR
    TF -.->|"crea"| S3[("S3")]
```

La instancia no tiene SSH ni el puerto 22 abierto: se entra por Session Manager. Si el despliegue no arranca sano, el script vuelve a la imagen anterior. Detalles y pasos en [deploy/README.md](deploy/README.md).

## Stack y decisiones clave

- **Backend:** Spring Boot 4, Java 25, PostgreSQL con PostGIS, Liquibase y Spring Modulith (un test verifica las fronteras entre módulos).
- **Frontend:** SPA con Vite, React 19, React Router, Tailwind, Zustand y MapLibre.
- **Contrato:** `api/openapi.json` se genera en `mvn verify`, se versiona y de él salen los tipos de `web/`. La CI falla si difiere.
- **Infraestructura:** AWS (EC2, ECR, S3, SSM) con Terraform, Caddy y Docker Compose; copias en Backblaze B2.

| ADR | Decisión |
|---|---|
| [0001](docs/adr/0001-monorepo.md) | Un monorepo: un PR cambia el contrato y su cliente |
| [0002](docs/adr/0002-fechas-relativas.md) | Fechas relativas: viajes hechos y plantillas comparten modelo |
| [0003](docs/adr/0003-despliegue-aws.md) | Una EC2 con Compose y Terraform, sin SSH |
| [0004](docs/adr/0004-sesion.md) | Sesión propia: JWT de acceso, refresh en cookie y Argon2id |
| [0005](docs/adr/0005-acceso-google.md) | Google por OIDC con PKCE, hecho por el servidor |
| [0006](docs/adr/0006-itinerario-como-documento.md) | El itinerario se edita como documento |
| [0007](docs/adr/0007-enlaces-compartidos.md) | Enlaces compartidos: token con hash y revocación inmediata |
| [0008](docs/adr/0008-cola-de-trabajos.md) | Cola de trabajos en Postgres, sin broker |
| [0009](docs/adr/0009-frontend-spa.md) | SPA con Vite y React Router, sin Astro |

Además, la autorización está en una sola `TripAccessPolicy` (404 si no puedes leer el viaje, 403 si puedes leerlo pero no editarlo) y un test recorre todos los endpoints y falla si alguno no tiene su caso.

## Cómo arrancarlo en local

Requisitos:

- JDK 25, con `JAVA_HOME` apuntando a él. Maven no hace falta: lo descarga el wrapper.
- Node 22 o superior.
- Docker, para los tests de integración y `spring-boot:test-run` (Testcontainers arranca PostGIS).

```
# API con PostGIS en un contenedor de Testcontainers, en http://localhost:8080
cd api
./mvnw spring-boot:test-run

# Web con proxy a la API, en otra terminal
cd web
npm ci
npm run dev
```

Para ver el visor servido por la API: `npm run build` en `web/` y, en `api/`, `TRIPMAP_WEB_DIST=../web/dist ./mvnw spring-boot:test-run`. Con `./mvnw spring-boot:run` la API usa una base de datos PostgreSQL con PostGIS que ya tengas. El acceso con Google es opcional: sin `TRIPMAP_GOOGLE_CLIENT_ID` la app arranca igual y no pinta el botón.

## Estructura

```
api/                 Spring Boot 4, Java 25, Maven
web/                 SPA con Vite, React Router y Tailwind
deploy/              Terraform, compose de producción, Caddyfile y copias
contract-fixtures/   casos del itinerario compartidos por los tests de api y web
docker/              imagen propia de PostGIS (multiarquitectura)
docs/                plan, ADR y notas de diseño
```

## Tests

| Qué | Cómo |
|---|---|
| API: unitarios y de integración con JUnit y Testcontainers (PostGIS real, nunca H2), más la verificación de módulos | `cd api && ./mvnw verify` |
| Web: lógica pura y componentes con Vitest | `cd web && npm run typecheck && npm run test` |
| Web: flujos completos con Playwright contra el build, con la API simulada | `cd web && npm run test:e2e` |

Los casos de validación del itinerario (`contract-fixtures/`) pasan en JUnit y en Vitest, para que las reglas del servidor y del cliente no diverjan. Cobertura: `./mvnw verify` deja el informe en `api/target/site/jacoco` y `npm run test:coverage` en `web/coverage`.

## Licencia y créditos

Código bajo licencia [MIT](LICENSE).

- Mapa base: estilo Positron de [CARTO](https://carto.com/) con datos de [OpenStreetMap](https://www.openstreetmap.org/copyright) (© colaboradores de OpenStreetMap), y vista de satélite con imágenes de [Esri](https://www.esri.com/) World Imagery (Maxar, Earthstar Geographics y la comunidad de usuarios SIG). Se muestran con su atribución en el visor.
- Rutas con [OSRM](https://project-osrm.org/) y búsqueda de lugares con [Nominatim](https://nominatim.org/), ambos sobre datos de OpenStreetMap.
- Tipografías con [Fontsource](https://fontsource.org/): Newsreader, IBM Plex Mono y Schibsted Grotesk, bajo la licencia SIL Open Font.
