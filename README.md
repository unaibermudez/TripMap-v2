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

## Cómo arrancar

Hace falta un JDK 25 en `JAVA_HOME`. Maven no: lo descarga el wrapper.

```
cd api
./mvnw verify            # compila y pasa los tests
./mvnw spring-boot:run   # API en http://localhost:8080
```

`GET http://localhost:8080/actuator/health` responde `{"status":"UP"}`.
