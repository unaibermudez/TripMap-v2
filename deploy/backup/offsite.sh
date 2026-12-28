#!/usr/bin/env bash
# Copia externa (fuera de AWS) de los volcados de /opt/tripmap/backups con restic,
# hacia un bucket de Backblaze B2. Lo lanza pg-dump.sh tras un volcado correcto.
# Restic corre en un contenedor: no se instala nada en la instancia.
# Sin /opt/tripmap/restic.env sale con 0: la copia externa está apagada.
# Las fotos no entran (ver docs/PLAN.md, 4.5): ya están en S3.
set -euo pipefail

DIR=${TRIPMAP_DIR:-/opt/tripmap}
BACKUPS=${BACKUPS_DIR:-$DIR/backups}
ENV_FILE=${RESTIC_ENV_FILE:-$DIR/restic.env}
# Con la etiqueta fija, la arquitectura (arm64) la resuelve Docker.
RESTIC_IMAGE=${RESTIC_IMAGE:-restic/restic:0.18.1}
# Solo para pruebas: opciones extra de docker run (p. ej. -v para un repositorio local).
RESTIC_DOCKER_ARGS=${RESTIC_DOCKER_ARGS:-}

if [ ! -f "$ENV_FILE" ]; then
  echo "copia externa sin configurar ($ENV_FILE no existe); no se sube nada"
  exit 0
fi

# El fichero se pasa a docker con --env-file: los secretos no pasan por la línea
# de comandos ni por la salida. Valores sin comillas.
# shellcheck disable=SC2086
restic() {
  docker run --rm --env-file "$ENV_FILE" $RESTIC_DOCKER_ARGS \
    -v "$BACKUPS:/data:ro" "$RESTIC_IMAGE" --no-cache "$@"
}

# --host fijo: la retención agrupa por equipo y el nombre del contenedor cambia.
restic backup /data --host tripmap --tag pg-dump
# Retención: 7 diarias y 4 semanales. Lo demás se borra del bucket. Cada copia lleva
# los volcados de los 7 días anteriores: lo borrado tarda unas 5 semanas en
# desaparecer. Si cambia, se cambia también en la política de privacidad.
restic forget --host tripmap --tag pg-dump \
  --keep-daily 7 --keep-weekly 4 --prune
echo "copia externa hecha"
