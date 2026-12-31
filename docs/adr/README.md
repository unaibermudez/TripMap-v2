# Decisiones de arquitectura

Una nota corta por decisión (contexto, decisión, consecuencias), escrita en el
slice donde se aplica. Las decisiones pendientes de ADR están marcadas con
(ADR) en [PLAN.md](../PLAN.md).

| ADR | Decisión | Estado |
|---|---|---|
| [0001](0001-monorepo.md) | Monorepo | Aceptada (2026-12-11) |
| [0002](0002-fechas-relativas.md) | Fechas relativas | Aceptada (2026-12-11) |
| [0003](0003-despliegue-aws.md) | Despliegue en AWS: EC2, Compose, Terraform, OIDC y SSM | Aceptada (2026-12-11) |
| [0004](0004-sesion.md) | Sesión: JWT de acceso, refresh en cookie y Argon2id | Aceptada (2026-12-11) |
| [0005](0005-acceso-google.md) | Acceso con Google por OIDC con PKCE | Aceptada (2026-12-11) |
| [0006](0006-itinerario-como-documento.md) | El itinerario se edita como documento | Aceptada (2026-12-11) |
| [0007](0007-enlaces-compartidos.md) | Enlaces compartidos: token con hash y revocación inmediata | Aceptada (2026-12-15) |
| [0008](0008-cola-de-trabajos.md) | Cola de trabajos en Postgres, sin broker | Aceptada (2026-12-16) |
| [0009](0009-frontend-spa.md) | Frontend: SPA con Vite y React Router, sin Astro | Aceptada (2026-12-11) |
| [0010](0010-fotos-privadas.md) | Fotos privadas: cookie de sesión propia y permiso por foto en los enlaces | Aceptada (2026-12-31) |
| [0011](0011-servidor-mcp.md) | Servidor MCP: OAuth propio, permisos por conexión y herramientas sobre tus viajes | Propuesta (2026-12-31) |
