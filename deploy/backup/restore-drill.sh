#!/usr/bin/env bash
# Ensayo de restauración: baja la última instantánea de restic a un directorio
# temporal, carga el volcado más reciente en un PostGIS efímero y comprueba que
# hay viajes. No toca la base de producción. Se lanza a mano (README, «Copias
# externas»), como root (SSM lo es); sale con 1 si algo falla.
set -euo pipefail

DIR=${TRIPMAP_DIR:-/opt/tripmap}
ENV_FILE=${RESTIC_ENV_FILE:-$DIR/restic.env}
RESTIC_IMAGE=${RESTIC_IMAGE:-restic/restic:0.18.1}
RESTIC_DOCKER_ARGS=${RESTIC_DOCKER_ARGS:-}

if [ ! -f "$ENV_FILE" ]; then
  echo "copia externa sin configurar ($ENV_FILE no existe); nada que ensayar" >&2
  exit 1
fi

# Usuario, base e imagen de PostGIS salen del .env de producción. La imagen ya
# está en la instancia (es la de la base), así que no se descarga nada.
env_value() { sed -n "s/^$1=//p" "$DIR/.env" 2>/dev/null | head -n1; }
PG_USER=${DRILL_PG_USER:-$(env_value POSTGRES_USER)}
PG_DB=${DRILL_PG_DB:-$(env_value POSTGRES_DB)}
PG_IMAGE=${DRILL_PG_IMAGE:-$(env_value POSTGIS_IMAGE)}
PG_USER=${PG_USER:-tripmap}
PG_DB=${PG_DB:-tripmap}
if [ -z "$PG_IMAGE" ]; then
  echo "falta la imagen de PostGIS: define DRILL_PG_IMAGE o POSTGIS_IMAGE en $DIR/.env" >&2
  exit 1
fi

work=$(mktemp -d)
container="tripmap-restore-drill-$$"
cleanup() {
  docker rm -fv "$container" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

# shellcheck disable=SC2086
docker run --rm --env-file "$ENV_FILE" $RESTIC_DOCKER_ARGS \
  -v "$work:/restore" "$RESTIC_IMAGE" --no-cache \
  restore latest --host tripmap --tag pg-dump --target /restore

dump=$(find "$work" -name 'tripmap-*.sql.gz' | sort | tail -n1)
if [ -z "$dump" ]; then
  echo "la instantánea no trae ningún tripmap-*.sql.gz" >&2
  exit 1
fi
gzip -t "$dump"
echo "volcado restaurado: $(basename "$dump")"

# La misma imagen que la base de producción (POSTGIS_IMAGE de .env, la que usa
# compose.yml). Normalmente ya está en la instancia; si no, se intenta bajar.
if ! docker image inspect "$PG_IMAGE" >/dev/null 2>&1 && ! docker pull -q "$PG_IMAGE" >/dev/null; then
  echo "la imagen $PG_IMAGE no está en la instancia y no se pudo descargar (¿sesión de ECR caducada?)" >&2
  exit 1
fi

# Contraseña de usar y tirar: el contenedor no publica puertos. Los datos van en
# tmpfs (la imagen declara su directorio como VOLUME, que de otro modo dejaría
# un volumen anónimo con datos de producción); en PostgreSQL 18 es /var/lib/postgresql.
docker run -d --name "$container" --tmpfs /var/lib/postgresql -e POSTGRES_USER="$PG_USER" -e POSTGRES_DB="$PG_DB" \
  -e POSTGRES_PASSWORD=drill "$PG_IMAGE" >/dev/null
# pg_isready responde también durante el arranque inicial de la imagen, antes de
# que el servidor definitivo esté listo; se espera a una consulta real, dos veces.
ok=0
for _ in $(seq 1 60); do
  if docker exec "$container" psql -U "$PG_USER" -d "$PG_DB" -Atc 'select 1' >/dev/null 2>&1; then
    ok=$((ok + 1))
    [ "$ok" -ge 2 ] && break
  else
    ok=0
  fi
  sleep 2
done
[ "$ok" -ge 2 ] || { echo "el PostgreSQL efímero no arrancó" >&2; exit 1; }

gunzip -c "$dump" | docker exec -i "$container" psql -q -v ON_ERROR_STOP=1 \
  -U "$PG_USER" -d "$PG_DB" >/dev/null

trips=$(docker exec "$container" psql -U "$PG_USER" -d "$PG_DB" -Atc 'select count(*) from trip')
if [ "${trips:-0}" -le 0 ]; then
  echo "ensayo FALLIDO: la tabla trip está vacía" >&2
  exit 1
fi
echo "ensayo correcto: $trips viajes en la copia restaurada"
