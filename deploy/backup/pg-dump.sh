#!/bin/sh
# Volcado diario de PostgreSQL a /opt/tripmap/backups, comprimido y con
# rotación de 7 días. Lo lanza tripmap-backup.timer (instalado por el user-data).
# La copia fuera de AWS es el slice 4.5.
set -eu

DIR=/opt/tripmap
OUT="$DIR/backups"
KEEP_DAYS=7
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

mkdir -p "$OUT"
cd "$DIR"

# Se escribe a un temporal y se renombra al final: un fallo a medias no deja un
# .sql.gz truncado que parezca válido. pg_dump toma el usuario y la base del
# entorno del propio contenedor.
tmp="$OUT/.dump-$STAMP.tmp"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip > "$tmp"
mv "$tmp" "$OUT/tripmap-$STAMP.sql.gz"

find "$OUT" -name 'tripmap-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
echo "copia creada: $OUT/tripmap-$STAMP.sql.gz"