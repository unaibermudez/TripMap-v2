# Despliegue en AWS

Una instancia EC2 `t4g.small` (Graviton, arm64, 2 GB) con Docker Compose, creada con Terraform. No tiene SSH: se entra por Session Manager y GitHub Actions despliega con SSM Run Command (slice 0.7). Las razones, en [ADR 0003](../docs/adr/0003-despliegue-aws.md).

## Arquitectura

```
navegador ──HTTPS──▶ Elastic IP ──▶ EC2 t4g.small (Ubuntu 24.04 arm64)
                                     └─ Docker Compose
                                         ├─ caddy  (80/443, TLS automático)
                                         ├─ app    (Spring Boot, imagen de ECR)
                                         └─ db     (PostGIS, volumen persistente)
GitHub Actions ──OIDC──▶ rol tripmap-github-deploy ──▶ ECR (push) + SSM SendCommand
instancia ──rol de instancia──▶ ECR (pull), S3 (fotos), SSM
```

Contenido de esta carpeta:

| Fichero | Qué es |
|---|---|
| `terraform/` | VPC por defecto, grupo de seguridad (solo 80 y 443), instancia, IP elástica, ECR, bucket de fotos, roles de IAM, proveedor OIDC de GitHub y alerta de presupuesto |
| `compose.yml` | Producción: Caddy, la app y PostGIS. Solo Caddy publica puertos |
| `compose.local.yml` | Override para probar en local sin TLS; sustituye la app por `traefik/whoami` hasta que exista su imagen |
| `Caddyfile` | TLS automático, compresión, cabeceras de seguridad y proxy a `app:8080` |
| `.env.example` | Plantilla del `.env` de la instancia |

Región por defecto: `eu-west-3` (París). Es una región UE sin activación previa y tiene `t4g`. Madrid (`eu-south-2`) está más cerca pero hay que activarla en la cuenta; se cambia con la variable `region`.

## Requisitos

- Cuenta de AWS y credenciales locales con permisos de administración (`aws configure sso` o `aws configure`).
- Terraform 1.10 o superior y AWS CLI.
- Un dominio o subdominio cuyo DNS puedas editar.
- Un correo para los avisos de presupuesto.
- El paquete `tripmap-postgis` de GHCR público, o un `docker login ghcr.io` hecho en la instancia: si es privado, `docker compose pull` falla.

## Pasos manuales

1. **Credenciales.** Comprueba que apuntan a la cuenta y región correctas: `aws sts get-caller-identity`.
2. **Bucket del estado.** Se crea a mano, una sola vez, porque Terraform lo necesita antes de existir:
   ```
   aws s3api create-bucket --bucket tripmap-tfstate-<sufijo> --region eu-west-3 \
     --create-bucket-configuration LocationConstraint=eu-west-3
   aws s3api put-public-access-block --bucket tripmap-tfstate-<sufijo> \
     --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
   aws s3api put-bucket-versioning --bucket tripmap-tfstate-<sufijo> --versioning-configuration Status=Enabled
   ```
3. **Configuración.** En `deploy/terraform/`:
   ```
   cp backend.hcl.example backend.hcl          # pon el nombre del bucket
   cp terraform.tfvars.example terraform.tfvars # pon domain y budget_email
   ```
   Si otro proyecto de la cuenta ya creó el proveedor OIDC de GitHub (solo puede haber uno), añade `create_github_oidc_provider = false`.
4. **Inicializar y revisar.**
   ```
   terraform init -backend-config=backend.hcl
   terraform plan
   ```
5. **Aplicar.** `terraform apply`. Confirma la suscripción del correo de presupuesto cuando llegue el mensaje de AWS.
6. **DNS.** Crea un registro `A` de tu dominio hacia la IP elástica (`terraform output dns_record`). Caddy no consigue el certificado hasta que el dominio resuelve a la instancia.
7. **Copiar los ficheros a la instancia.** El cloud-init tarda unos minutos; comprueba que terminó con `cloud-init status` dentro de la sesión. Después, entra por Session Manager (ver abajo) y trae `compose.yml` y `Caddyfile` a `/opt/tripmap` (el despliegue del 0.7 lo automatiza; hasta entonces, pega su contenido).
8. **El `.env`.** Dentro de la sesión, crea `/opt/tripmap/.env` a partir de `.env.example`, con una contraseña de Postgres real, `TRIPMAP_DOMAIN`, `APP_IMAGE` y `PHOTOS_BUCKET` (`terraform output`). Que solo lo lea root: `chmod 600 /opt/tripmap/.env`. No se sube a git.
9. **Variables de GitHub** (Settings, Secrets and variables, Actions, pestaña Variables). No son secretos:

   | Variable | Valor |
   |---|---|
   | `AWS_ROLE_ARN` | `terraform output github_deploy_role_arn` |
   | `AWS_REGION` | la región elegida, `eu-west-3` por defecto |
   | `ECR_REPOSITORY` | `tripmap-app` |
   | `INSTANCE_ID` | `terraform output instance_id` |
   | `DEPLOY_ENABLED` | `true` cuando el despliegue continuo deba actuar |

## Entrar en la instancia

Hace falta el plugin de Session Manager para la AWS CLI.

```
aws ssm start-session --target <instance_id> --region eu-west-3
sudo -i
cd /opt/tripmap
docker compose ps
docker compose logs -f app
```

## Probar el compose en local

```
cd deploy
docker compose --env-file .env.example -f compose.yml -f compose.local.yml up -d
curl -i http://localhost:8080/
docker compose --env-file .env.example -f compose.yml -f compose.local.yml down -v
```

Caddy sirve en `http://localhost:8080` sin TLS y enruta a `whoami` en lugar de la app. La base de datos usa `postgis/postgis` (amd64) porque la imagen propia vive en GHCR.

## Costes aproximados

Precios de lista de París, al mes y sin créditos:

| Concepto | USD |
|---|---|
| `t4g.small` (24 h) | 14 a 15 |
| EBS gp3 de 20 GB | 1,8 |
| IPv4 pública (la IP elástica) | 3,7 |
| ECR, S3 y SSM | menos de 1 |
| **Total** | **unos 20** |

Hasta 2027-05-28 lo cubren los créditos. El presupuesto por defecto es de 20 USD con avisos al 80 y al 100 %, y como el gasto base ya ronda esa cifra, sube `budget_limit_usd` si los avisos molestan. Cubre toda la cuenta, que se comparte con otro proyecto. No hay NAT Gateway ni balanceador, que serían la partida más cara.

## Notas

- `terraform apply` no recrea la instancia por una AMI nueva o un cambio del script de arranque (`ignore_changes`), para no perder la base de datos. Para recrearla a propósito: `terraform apply -replace=aws_instance.app`; los datos de Postgres viven en el disco de la instancia, así que antes hay que tener copia.
- Si la RAM no basta: `instance_type = "t4g.medium"` y `terraform apply` (reinicia la instancia).
