# 0003. Despliegue en AWS

Fecha: 2026-12-11. Estado: aceptada.

## Contexto

La v2 necesita un servidor propio: API, PostGIS, fotos y TLS. Lo mantiene una
sola persona, con créditos de AWS hasta 2027-05-28 y unos 15 a 20 USD al mes
después. La cuenta de AWS se comparte con otro proyecto. El proyecto también
quiere dejar evidencia pública de infraestructura como código.

## Decisión

- **EC2 `t4g.small` con Docker Compose** (Caddy, la app y PostGIS), descrito en
  Terraform (`deploy/terraform/`). Ubuntu 24.04 arm64 (Graviton), 2 GB de RAM,
  swap de 2 GB y límites de memoria en compose y en la JVM. Si no basta, se
  cambia a `t4g.medium` con una variable.
- **Sin SSH.** El grupo de seguridad solo abre 80 y 443. Se entra con SSM
  Session Manager, y la instancia no tiene par de claves.
- **GitHub Actions por OIDC y SSM Run Command.** El rol `tripmap-github-deploy`
  solo lo puede asumir la rama `main` del repositorio, sin claves guardadas en
  GitHub. Sus permisos: subir a un ECR concreto y `ssm:SendCommand` sobre esa
  instancia con `AWS-RunShellScript`.
- **S3 para las fotos**, bucket privado con cifrado y bloqueo de acceso
  público, en lugar de Garage u otro almacén propio en la instancia.
- **Copias en Backblaze B2**, fuera de AWS (slice 4.5), con restic.
- Región `eu-west-3`: UE, con `t4g`, y sin activación previa como la de
  Madrid.

## Alternativas descartadas

- **Lightsail:** más simple y con precio cerrado, pero no practica IAM, OIDC,
  ECR ni SSM, que es lo que el proyecto quiere demostrar, y deja menos margen
  para crecer.
- **ECS con Fargate y RDS:** es lo gestionado y lo habitual en una empresa, pero
  RDS con PostGIS cuesta por sí solo lo que toda la instancia, y Fargate más un
  balanceador lo duplican. Para un monolito con una sola réplica no aporta
  nada.
- **SSH con claves desde Actions:** obliga a guardar una clave privada en
  GitHub y a abrir el puerto 22.
- **Garage o MinIO en la instancia:** otro contenedor que mantener y un disco
  que vigilar, con 2 GB de RAM.

## Consecuencias

- Una sola instancia: sin alta disponibilidad, y un despliegue o un reinicio
  son segundos de corte. Es una decisión consciente para este tamaño.
- El estado de Postgres vive en el disco de la instancia; la copia nocturna
  (0.7) y la de B2 (4.5) son lo que protege los datos, no Terraform.
- Toda imagen tiene que publicar arm64.
- La infraestructura se reconstruye con `terraform apply`; mudarse de proveedor
  es reescribir `deploy/`, no la aplicación.
- El proveedor OIDC de GitHub es único por cuenta: la variable
  `create_github_oidc_provider` permite reutilizar el de otro proyecto.
- Se paga la IPv4 pública (unos 3,7 USD al mes) por tener una IP fija y
  Caddy directo, en lugar de un balanceador.
