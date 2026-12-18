#!/usr/bin/env bash
# Volcado diario de PostgreSQL a /opt/tripmap/backups, comprimido y con
# rotación de 7 días. Lo lanza tripmap-backup.timer (instalado por el user-data).
# Al final lanza offsite.sh (copia externa con restic, slice 4.5), que no hace
# nada mientras no exista /opt/tripmap/restic.env.
# Tras cada paso bueno publica una métrica en CloudWatch (TripMap/BackupSucceeded,
# Kind=local u offsite). La alarma de Terraform salta si deja de llegar: es el
# aviso de que la copia no se hizo. Publicar es best effort y nunca rompe la copia.
set -euo pipefail

export PATH="$PATH:/snap/bin"

DIR=/opt/tripmap
OUT="$DIR/backups"
KEEP_DAYS=7
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
ENV_FILE=${RESTIC_ENV_FILE:-$DIR/restic.env}

# La CLI de AWS (snap, ya instalada para el despliegue) usa el rol de la
# instancia. La región se pide a IMDSv2 porque aquí no hay configuración.
publish_metric() {
  local kind=$1 token region
  {
    token=$(curl -fsS --max-time 5 -X PUT http://169.254.169.254/latest/api/token \
      -H 'X-aws-ec2-metadata-token-ttl-seconds: 60') &&
    region=$(curl -fsS --max-time 5 -H "X-aws-ec2-metadata-token: $token" \
      http://169.254.169.254/latest/meta-data/placement/region) &&
    aws --cli-connect-timeout 10 --cli-read-timeout 20 cloudwatch put-metric-data --region "$region" --namespace TripMap \
      --metric-name BackupSucceeded --dimensions "Kind=$kind" --value 1 --unit Count
  } || echo "aviso: no se pudo publicar la métrica de copia ($kind)" >&2
}

mkdir -p "$OUT"
cd "$DIR"

# Se escribe a un temporal y se renombra al final: un fallo a medias no deja un
# .sql.gz truncado que parezca válido. Con pipefail, si pg_dump falla falla todo
# el pipe. pg_dump toma el usuario y la base del entorno del propio contenedor.
tmp="$OUT/.dump-$STAMP.tmp"
trap 'rm -f "$tmp"' EXIT
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip > "$tmp"

# Un volcado vacío o corrupto no es una copia: no se guarda ni rota las buenas.
if [ ! -s "$tmp" ] || ! gzip -t "$tmp"; then
  echo "el volcado no es válido; no se guarda ni se rota" >&2
  exit 1
fi
mv "$tmp" "$OUT/tripmap-$STAMP.sql.gz"

# Se borra por antigüedad, pero nunca la copia recién creada y validada.
find "$OUT" -name 'tripmap-*.sql.gz' -mtime +"$KEEP_DAYS" ! -name "tripmap-$STAMP.sql.gz" -delete
echo "copia creada: $OUT/tripmap-$STAMP.sql.gz"
publish_metric local

# Solo se llega aquí con un volcado válido. Si la subida falla, el volcado local
# ya está y el servicio sale en error para que se note.
"$(dirname "$0")/offsite.sh"
# Misma condición que offsite.sh (RESTIC_ENV_FILE): si solo uno de los dos mira
# el fichero, se publicaría una métrica de subida que no se hizo.
if [ -f "$ENV_FILE" ]; then
  publish_metric offsite
fi
