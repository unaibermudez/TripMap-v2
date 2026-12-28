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
| `terraform/` | VPC por defecto, grupo de seguridad (solo 80 y 443), instancia, IP elástica, dos repositorios ECR (app y PostGIS), bucket de fotos, roles de IAM, proveedor OIDC de GitHub, alerta de presupuesto y aviso de copias (SNS y alarmas de CloudWatch) |
| `compose.yml` | Producción: Caddy, la app y PostGIS. Solo Caddy publica puertos |
| `compose.local.yml` | Override para probar en local sin TLS, con la imagen de la app construida en local (`tripmap-app:local`) |
| `remote-deploy.sh` | Script que SSM ejecuta en la instancia en cada despliegue |
| `backup/pg-dump.sh` | Volcado nocturno de PostgreSQL, lanzado por un temporizador de systemd |
| `backup/offsite.sh`, `backup/restore-drill.sh` | Copia externa a B2 con restic (apagada hasta tener `restic.env`) y ensayo de restauración |
| `restic.env.example` | Plantilla de `/opt/tripmap/restic.env` |
| `Caddyfile` | TLS automático, compresión, cabeceras de seguridad y proxy a `app:8080` |
| `.env.example` | Plantilla del `.env` de la instancia |

Región por defecto: `eu-west-3` (París). Es una región UE sin activación previa y tiene `t4g`. Madrid (`eu-south-2`) está más cerca pero hay que activarla en la cuenta; se cambia con la variable `region`.

## Requisitos

- Cuenta de AWS y credenciales locales con permisos de administración (`aws configure sso` o `aws configure`).
- Terraform 1.10 o superior y AWS CLI.
- Un dominio o subdominio cuyo DNS puedas editar.
- Un correo para los avisos (`budget_email`).
- Docker en tu máquina, solo para el primer push de la imagen de PostGIS si no quieres esperar al workflow (opcional).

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
   Si la cuenta ya tiene el proveedor OIDC de GitHub (solo puede haber uno), añade `create_github_oidc_provider = false`.
4. **Inicializar y revisar.**
   ```
   terraform init -backend-config=backend.hcl
   terraform plan
   ```
5. **Aplicar.** `terraform apply`.
6. **DNS.** Crea un registro `A` de tu dominio hacia la IP elástica (`terraform output dns_record`). Caddy no consigue el certificado hasta que el dominio resuelve a la instancia.
7. **Esperar al cloud-init.** Tarda unos minutos; comprueba que terminó con `cloud-init status` dentro de la sesión (ver abajo). `compose.yml`, el `Caddyfile` y el script de copias no se copian a mano: cada despliegue los sube al bucket y la instancia los baja a `/opt/tripmap`.
8. **El `.env`.** Dentro de la sesión, crea `/opt/tripmap/.env` a partir de `.env.example`, con una contraseña de Postgres real, `TRIPMAP_DOMAIN`, `POSTGIS_IMAGE` (`ecr_postgis_repository_url` con la etiqueta `latest`), `APP_IMAGE` (déjala vacía: el primer despliegue la rellena; una vacía o con etiqueta `latest` no cuenta como imagen anterior) y `PHOTOS_BUCKET` (`terraform output`), además del par RSA del JWT (`TRIPMAP_JWT_PRIVATE_KEY` y `TRIPMAP_JWT_PUBLIC_KEY`; la plantilla dice cómo generarlo). Sin él, la app no arranca. Que solo lo lea root: `chmod 600 /opt/tripmap/.env`. No se sube a git.
9. **Variables de GitHub** (Settings, Secrets and variables, Actions, pestaña Variables). No son secretos:

   | Variable | Valor |
   |---|---|
   | `AWS_ROLE_ARN` | `terraform output github_deploy_role_arn` |
   | `AWS_REGION` | la región elegida, `eu-west-3` por defecto |
   | `ECR_REPOSITORY` | `tripmap-app` |
   | `INSTANCE_ID` | `terraform output instance_id` |
   | `PHOTOS_BUCKET` | `terraform output photos_bucket`; por ahí pasan los ficheros de despliegue |
   | `DEPLOY_ENABLED` | `true` cuando el despliegue continuo deba actuar |

10. **Primer despliegue.** Con `DEPLOY_ENABLED` en `true`: lanza a mano el workflow *Imagen PostGIS* (Actions, Run workflow, rama `main`), que publica también en ECR, y espera a que termine. Después, un push a `main` con la CI en verde despliega solo, o lanza *Despliegue* a mano. Comprueba `https://<dominio>/t/islandia-2026`.

## Acceso con Google

Opcional: sin `TRIPMAP_GOOGLE_CLIENT_ID` la app arranca igual y la web no pinta el botón. El proyecto de Google Cloud es gratis y, con solo `openid email profile`, la pantalla de consentimiento no necesita que Google la verifique (ADR 0005).

1. En [console.cloud.google.com](https://console.cloud.google.com), crea un proyecto propio (por ejemplo `tripmap`).
2. **Pantalla de consentimiento** (Google Auth Platform, Branding y Audience): tipo *External*, nombre de la app, correo de soporte y, en *Data Access*, solo los ámbitos `openid`, `.../auth/userinfo.email` y `.../auth/userinfo.profile`. Mientras esté en modo *Testing* solo entran los usuarios de prueba que añadas; publícala (*In production*) cuando quieras abrir el acceso.
3. **Cliente OAuth** (Clients, Create client): tipo *Web application*, con estas URIs de redirección autorizadas:
   - `http://localhost:8080/login/oauth2/code/google` (desarrollo)
   - `https://<dominio>/login/oauth2/code/google` (producción)

   No hacen falta orígenes de JavaScript: el baile lo hace el servidor.
4. Copia el ID y el secreto del cliente a `TRIPMAP_GOOGLE_CLIENT_ID` y `TRIPMAP_GOOGLE_CLIENT_SECRET` en `/opt/tripmap/.env` (en local, como variables de entorno) y reinicia la app. El secreto no se sube a git.
5. Comprueba que `https://<dominio>/api/v1/auth/providers` responde `{"google":true}`.

Con el registro cerrado (`TRIPMAP_REGISTRATION_ENABLED=false`), Google no crea cuentas nuevas: solo entran, o se vinculan por email verificado, las que ya existen.

## Correo

Verificación de la dirección y recuperación de contraseña, por SMTP con Resend (plan gratuito: 100 correos al día y 3.000 al mes). Opcional: sin configurar, el envío es simulado y solo queda en el log.

1. En Resend, añade el dominio con la región de Irlanda (`eu-west-1`) y crea en el DNS los registros que muestra, en Cloudflare sin proxy. Van en `send.<dominio>` y `resend._domainkey.<dominio>`: los MX de la raíz, que son los del reenvío de correo, no se tocan.
2. Deja desactivado el seguimiento de aperturas y de clics del dominio (es el valor por defecto): el de clics reescribe los enlaces, también los que llevan token, y la política de privacidad dice que no se usa.
3. Crea una clave de API con permiso solo de envío, limitada al dominio. Solo se ve al crearla.
4. En `/opt/tripmap/.env`:

   ```
   TRIPMAP_SMTP_HOST=smtp.resend.com
   TRIPMAP_SMTP_USERNAME=resend
   TRIPMAP_SMTP_PASSWORD=<clave de API>
   TRIPMAP_MAIL_FROM=<remitente del dominio>
   ```

   La clave no se sube a git. Reinicia la app con `docker compose up -d app`.
5. Pide restablecer la contraseña de una cuenta propia y comprueba que el correo llega y que su enlace apunta al dominio de TripMap. Los envíos fallidos se reintentan y quedan en el log como «Trabajo … (identity.email) fallido».

Si se cambia de proveedor, basta con cambiar las cuatro variables, el DNS y la política de privacidad (`web/src/routes/PrivacyPage.tsx`). Antes de Resend se usó Brevo, que reescribía los enlaces.

En producción hace falta el correo verificado para publicar viajes y subir fotos (`tripmap.mail.require-verified-email` en `application-prod.yaml`). Si los correos dejan de llegar, las cuentas nuevas con contraseña no pueden hacer ninguna de las dos cosas.

## IP del cliente y límite de peticiones

El límite de peticiones de la API (`RateLimitFilter`) distingue clientes por IP. Con `server.forward-headers-strategy: framework`, la app toma esa IP de la **primera entrada** de `X-Forwarded-For`. Solo es fiable si Caddy **sobrescribe** la cabecera con la IP real del cliente en vez de añadirla a la que mande el navegador, y si Caddy es lo único que alcanza a la app (solo él publica puertos).

Caddy ya lo hace por defecto: un `reverse_proxy` sin `trusted_proxies` descarta el `X-Forwarded-For` entrante y pone la dirección del cliente. Por eso el `Caddyfile` **no debe** declarar `trusted_proxies` mientras Caddy dé la cara directamente a internet.

Si algún día se pone un CDN o un balanceador delante de Caddy, hay que revisarlo: Caddy vería la IP del CDN como cliente (todos los usuarios compartirían cubo y el límite los bloquearía a la vez) o, si se le declara `trusted_proxies`, pasaría a fiarse de lo que mande el CDN. Entonces habrá que ajustar `trusted_proxies` y `client_ip_headers` en Caddy y comprobar con `RateLimitForwardedForTest` qué entrada de la cadena usa la app.

## Despliegue continuo

`Despliegue` (`.github/workflows/deploy.yml`) se dispara cuando la CI de `main` termina en verde y solo actúa si `DEPLOY_ENABLED` es `true`. Un runner arm64 construye la imagen (`Dockerfile` de la raíz), la sube a ECR con la etiqueta del commit y `latest`, y un segundo job sube los ficheros de `deploy/` al bucket y lanza `remote-deploy.sh` en la instancia con SSM Run Command. Ese script baja la imagen, hace `docker compose up -d` y espera a que la app esté `healthy` (hasta 4 minutos). Si no lo está, vuelve a la imagen anterior (la de `APP_IMAGE` en el `.env`) y el job falla; en el primer despliegue no hay imagen anterior válida, así que solo falla. Tras un despliegue sano se borran las imágenes de la app salvo la actual y la anterior. El job muestra la salida del script. Solo hay un despliegue a la vez.

**Runners arm64.** El job de build usa `ubuntu-24.04-arm`, que debe estar disponible para repos privados en el plan de GitHub. Si no lo está, cambia `runs-on` a `ubuntu-24.04` y construye con QEMU (`docker/setup-qemu-action`); la alternativa está preparada como comentario en `deploy.yml`. La construcción será bastante más lenta.


### Rollback

El automático ya cubre un despliegue que no arranca. *Despliegue* manual siempre usa el `HEAD` de `main`. Para volver a mano a un commit anterior, entra por Session Manager y ejecuta:

```
cd /opt/tripmap
APP_IMAGE=<repositorio>:<sha-anterior> docker compose up -d
sed -i 's|^APP_IMAGE=.*|APP_IMAGE=<repositorio>:<sha-anterior>|' .env
```

ECR conserva las 10 últimas imágenes. Si el fallo es de datos, las copias están en `/opt/tripmap/backups`.

## Copia nocturna

`tripmap-backup.timer` (instalado por el user-data) lanza `backup/pg-dump.sh` cada noche hacia las 03:30 UTC. Deja `tripmap-<fecha>.sql.gz` en `/opt/tripmap/backups` y borra los de más de 7 días. Restaurar: `gunzip -c <fichero> | docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`. Es una copia en el mismo disco; la de fuera de AWS está en «Copias externas».

## Copias externas (Backblaze B2)

Apagadas hasta que exista `/opt/tripmap/restic.env`. Al acabar el volcado nocturno, `pg-dump.sh` lanza `backup/offsite.sh`, que sube `/opt/tripmap/backups` con restic (en un contenedor, sin instalar nada) a B2 y conserva 7 copias diarias y 4 semanales. Sin el fichero no hace nada y sale con 0. Si la subida falla, `tripmap-backup.service` queda en error (`systemctl status tripmap-backup`); el volcado local se hizo igualmente. Las fotos no se copian todavía (siguen solo en S3, ver la bitácora del slice 4.5 en `docs/PLAN.md`).

Para activarlas:

1. En Backblaze B2: crea la cuenta en la región **EU Central** (no se puede cambiar después) y un bucket **privado** (p. ej. `tripmap-backups`), sin Object Lock, porque restic borra las copias antiguas, y con el ciclo de vida «Keep only the last version». En «Application Keys», crea una clave de aplicación **limitada a ese bucket** (lectura y escritura). Apunta el `keyID` y la `applicationKey`: solo se muestran una vez.
2. Genera una contraseña para el repositorio restic (p. ej. `openssl rand -base64 32`) y **guárdala también fuera de la instancia** (gestor de contraseñas): sin ella las copias no se pueden leer.
3. Por SSM (`aws ssm start-session`, ver abajo), crea `/opt/tripmap/restic.env` con la plantilla de `deploy/restic.env.example` (sin comillas) y cierra los permisos:

   ```
   sudo install -m 600 /dev/null /opt/tripmap/restic.env
   sudo nano /opt/tripmap/restic.env
   ```

4. Inicializa el repositorio, una sola vez:

   ```
   sudo docker run --rm --env-file /opt/tripmap/restic.env restic/restic:0.18.1 init
   ```

5. Prueba la subida y el ensayo de restauración:

   ```
   sudo /opt/tripmap/backup/offsite.sh
   sudo /opt/tripmap/backup/restore-drill.sh
   ```

   El ensayo baja la última instantánea a un directorio temporal, la carga en un PostGIS efímero y comprueba que hay viajes. No toca la base de producción. Termina con `ensayo correcto: N viajes ...`; repítelo de vez en cuando.

Restaurar de verdad, en una instancia nueva o tras perder el disco: con `restic.env` puesto,

```
cd /opt/tripmap
sudo mkdir /tmp/restore
sudo docker run --rm --env-file /opt/tripmap/restic.env -v /tmp/restore:/restore restic/restic:0.18.1 restore latest --host tripmap --target /restore
sudo gunzip -c /tmp/restore/data/tripmap-<fecha>.sql.gz | sudo docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

(`restic snapshots` lista las instantáneas; `restore <id>` restaura una concreta.)

## Aviso si la copia no llega

Tras cada volcado bueno, `pg-dump.sh` publica la métrica `TripMap/BackupSucceeded` en CloudWatch con `Kind=local` (y `Kind=offsite` tras una subida buena a B2, solo si existe `restic.env`). Lo hace con la AWS CLI que ya tiene la instancia y el rol de instancia (permiso `cloudwatch:PutMetricData` acotado al espacio de nombres `TripMap`). Si publicar falla, solo deja un aviso en el log: la copia no se ve afectada.

Terraform crea el tema SNS `tripmap-alerts`, la suscripción por correo y una alarma por `Kind=local` que salta si no entra ningún dato en 26 h (volcado fallido, temporizador parado, instancia caída). Te llega un correo al saltar y otro al recuperarse. El aviso no es inmediato: llega unas 26 h después del último dato bueno, no en el momento del fallo (para eso está `systemctl status tripmap-backup`). La alarma de `Kind=offsite` existe solo con `offsite_backup_alarm_enabled = true`; actívala cuando actives B2, no antes (sin datos saltaría siempre).

Pasos:

1. Despliega primero (para que la instancia tenga el `pg-dump.sh` nuevo) y haz `terraform plan` y `terraform apply` en `deploy/terraform`. El correo es `alerts_email` o, si está vacío, `budget_email`.
2. **Confirma la suscripción**: SNS manda un correo «AWS Notification - Subscription Confirmation» con un enlace. Sin pulsarlo no llega ningún aviso.
3. Hasta que corra la primera copia con el script nuevo la alarma estará en alarma (sin datos cuenta como fallo) y puede llegar un correo; al publicarse el primer dato vuelve a OK. Para no esperar a la noche: `sudo systemctl start tripmap-backup` por SSM.
4. Al activar B2, pon `offsite_backup_alarm_enabled = true` y vuelve a aplicar.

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
docker build -t tripmap-app:local ..
docker compose --env-file .env.example -f compose.yml -f compose.local.yml up -d
curl -i http://localhost:8080/t/islandia-2026
docker compose --env-file .env.example -f compose.yml -f compose.local.yml down -v
```

Caddy sirve en `http://localhost:8080` sin TLS y enruta a la app construida en local (amd64). La base de datos usa `postgis/postgis` (amd64) porque la imagen propia está en ECR, que solo se alcanza con credenciales de AWS.

## Notas

- `terraform apply` no recrea la instancia por una AMI nueva o un cambio del script de arranque (`ignore_changes`), para no perder la base de datos. Para recrearla a propósito: `terraform apply -replace=aws_instance.app`; los datos de Postgres viven en el disco de la instancia, así que antes hay que tener copia.
- Si la RAM no basta: `instance_type = "t4g.medium"` y `terraform apply` (reinicia la instancia).
