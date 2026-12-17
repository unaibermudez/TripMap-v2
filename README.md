# TripMap v2

Viajes contados en un mapa con su línea de tiempo, con cuentas, editor,
enlaces para compartir y un catálogo de viajes hechos e itinerarios
plantilla. Es la segunda versión de
[TripMap](https://github.com/unaibermudez/TripMap), que era un sitio
estático: esta añade un backend en Spring Boot con PostgreSQL y PostGIS.

En desarrollo. El plan, los hitos y lo que ya está hecho están en
[docs/PLAN.md](docs/PLAN.md); las decisiones de arquitectura, en
[docs/adr/](docs/adr/README.md).

## Estructura

```
api/                 Spring Boot 4, Java 25, Maven
web/                 SPA con Vite, React Router y Tailwind
deploy/              Terraform, compose de producción y Caddyfile
contract-fixtures/   casos del itinerario compartidos por los tests de api y web
docs/                plan y ADR
```

## Arquitectura

```mermaid
flowchart LR
    B[Navegador] -->|HTTPS| C[Caddy<br/>TLS automático]
    C --> J
    subgraph J[Jar de Spring Boot]
        direction TB
        S[SPA<br/>estáticos de Vite]
        A[API REST /api/v1]
        subgraph M[Módulos Spring Modulith]
            direction LR
            identity --- trips --- sharing
            media --- jobs --- routing
            geocoding --- platform
        end
        A --> M
    end
    J --> P[(PostgreSQL + PostGIS<br/>datos y cola jobs)]
    J --> S3[(S3<br/>fotos)]
    J -.->|desde la cola, 1 req/s| O[OSRM]
    J -.->|limitador en memoria, 1 req/s| N[Nominatim]
    B -.->|URLs firmadas| S3
```

El navegador solo habla con Caddy. La SPA y la API salen del mismo jar, así que
no hay CORS y la cookie de refresh puede ser `SameSite=Strict`. La cola de
trabajos es una tabla de Postgres: los trabajos se encolan en la misma
transacción que el cambio que los origina. Las rutas de carretera (OSRM) pasan
por ella (`trips.route`); la geocodificación (Nominatim) no: `/geocode` tiene
su propio limitador de un turno por segundo en memoria.

## Por qué así

- **Un monorepo.** Un PR cambia el contrato y su cliente, con una sola CI:
  [ADR 0001](docs/adr/0001-monorepo.md).
- **Fechas relativas.** Días 1, 2... y una fecha de inicio opcional: viajes
  hechos y plantillas comparten modelo: [ADR 0002](docs/adr/0002-fechas-relativas.md).
- **Una sola EC2 con Compose y Terraform.** Barato, reproducible y sin SSH:
  [ADR 0003](docs/adr/0003-despliegue-aws.md).
- **Sesión propia con JWT y refresh en cookie.** Sin proveedor externo, y el
  Bearer se prueba igual con curl: [ADR 0004](docs/adr/0004-sesion.md).
- **Google por OIDC con PKCE, en el servidor.** Acaba en la misma sesión y el
  token de Google no llega al navegador: [ADR 0005](docs/adr/0005-acceso-google.md).
- **El itinerario se edita como documento.** Las reglas dependen del orden de
  todo el viaje; con `ETag` se valida de una vez:
  [ADR 0006](docs/adr/0006-itinerario-como-documento.md).
- **Enlaces con token guardado como hash.** Un volcado de la base no da acceso
  y revocar es inmediato: [ADR 0007](docs/adr/0007-enlaces-compartidos.md).
- **Cola en Postgres, sin broker.** Menos piezas que operar para el volumen que
  hay: [ADR 0008](docs/adr/0008-cola-de-trabajos.md).

## Cobertura

La CI sube los informes como artefactos y pone el porcentaje en el resumen del
job. En local:

```
cd api && ./mvnw verify          # informe en api/target/site/jacoco
cd web && npm run test:coverage  # informe en web/coverage
```
## Cómo arrancar

Hace falta un JDK 25 en `JAVA_HOME`. Maven no: lo descarga el wrapper.

```
cd api
./mvnw verify            # compila y pasa los tests
./mvnw spring-boot:run   # API en http://localhost:8080
```

`GET http://localhost:8080/actuator/health` responde `{"status":"UP"}`.
