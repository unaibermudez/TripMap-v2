---
paths:
  - "api/**"
  - "contract-fixtures/**"
---

# Reglas de la API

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
