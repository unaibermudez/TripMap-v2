#!/usr/bin/env bash
# Volcado diario de PostgreSQL a /opt/tripmap/backups, comprimido y con
# rotación de 7 días. Lo lanza tripmap-backup.timer (instalado por el user-data).
# Al final lanza offsite.sh (copia externa con restic, slice 4.5), que no hace
# nada mientras no exista /opt/tripmap/restic.env.
set -euo pipefail

export PATH="$PATH:/snap/bin"

DIR=/opt/tripmap
OUT="$DIR/backups"
KEEP_DAYS=7
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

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

# Solo se llega aquí con un volcado válido. Si la subida falla, el volcado local
# ya está y el servicio sale en error para que se note.
"$(dirname "$0")/offsite.sh"
