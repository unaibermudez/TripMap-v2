# 0001. Monorepo

Fecha: 2026-12-11. Estado: aceptada.

## Contexto

La v2 tiene tres partes que cambian juntas: la API en Spring Boot, la SPA en
React y la infraestructura de despliegue. El contrato entre la API y la SPA se
genera desde la API (`api/openapi.json`) y la SPA saca de él sus tipos. Las
reglas del itinerario se comprueban en los dos lados con los mismos fixtures.
Lo desarrolla una sola persona.

## Decisión

Un único repositorio, `TripMap-v2`, con una carpeta por parte:

- `api/`: Maven, Spring Boot.
- `web/`: Vite, React.
- `deploy/`: compose, Caddyfile y Terraform.
- `contract-fixtures/`: casos válidos e inválidos que pasan en JUnit y en
  Vitest.
- `docs/`: el plan y las ADR.

La v1 sigue en su propio repo como sitio estático.

## Consecuencias

- Un cambio del contrato y su uso en el cliente van en el mismo commit y en
  el mismo PR; la CI comprueba los dos a la vez.
- Una sola CI con un job por parte. El de `web/` se salta mientras no exista
  `web/package.json`.
- Las versiones de la API y de la SPA no se publican por separado: se
  despliegan juntas en el mismo jar.
- El historial mezcla las tres partes; el ámbito del commit
  (`feat(api)`, `feat(web)`, `chore(deploy)`) dice cuál toca.
