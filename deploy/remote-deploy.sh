#!/bin/sh
# Se ejecuta en la instancia, como root, por SSM Run Command (lo lanza
# .github/workflows/deploy.yml). Recibe por entorno, escritas al principio por
# el workflow: AWS_REGION, REGISTRY, APP_IMAGE y DEPLOY_BUCKET.
set -eu

# aws-cli viene como snap y el PATH de SSM no incluye /snap/bin.
export PATH="$PATH:/snap/bin"

cd /opt/tripmap

# compose.yml, Caddyfile y el script de copias salen del repo, vía S3 (el repo
# es privado). Se copian antes de tocar nada: si falla aquí, no hay cambios.
aws s3 cp "s3://$DEPLOY_BUCKET/deploy/compose.yml" compose.yml --region "$AWS_REGION"
aws s3 cp "s3://$DEPLOY_BUCKET/deploy/Caddyfile" Caddyfile --region "$AWS_REGION"
mkdir -p backup backups
for script in pg-dump.sh offsite.sh restore-drill.sh; do
  aws s3 cp "s3://$DEPLOY_BUCKET/deploy/$script" "backup/$script" --region "$AWS_REGION"
  chmod 755 "backup/$script"
done

aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "$REGISTRY"

# La imagen que corre ahora es la de .env; solo se reescribe si el despliegue sale bien.
previous=$(sed -n 's/^APP_IMAGE=//p' .env)
# En el primer despliegue .env trae una APP_IMAGE vacía o con :latest: no es una
# imagen a la que volver.
case "$previous" in
  ''|*:latest) previous='' ;;
esac

wait_healthy() {
  deadline=$(( $(date +%s) + 240 ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    cid=$(docker compose ps -q app)
    status=""
    [ -n "$cid" ] && status=$(docker inspect --format '{{.State.Health.Status}}' "$cid")
    echo "app: ${status:-sin contenedor}"
    [ "$status" = healthy ] && return 0
    sleep 10
  done
  return 1
}

export APP_IMAGE
docker compose pull
docker compose up -d --remove-orphans

if wait_healthy; then
  sed -i "s|^APP_IMAGE=.*|APP_IMAGE=$APP_IMAGE|" .env
  # Se conservan la imagen actual y la anterior; el resto de la app se borra.
  docker image prune -f >/dev/null
  app_repo=${APP_IMAGE%:*}
  docker image ls --format '{{.Repository}}:{{.Tag}}' "$app_repo" | while read -r image; do
    [ "$image" = "$APP_IMAGE" ] || [ "$image" = "$previous" ] || docker image rm "$image" >/dev/null 2>&1 || true
  done
  echo "desplegado: $APP_IMAGE"
  exit 0
fi

echo "la app no ha llegado a healthy; logs:" >&2
docker compose logs --tail 80 app >&2
if [ -n "$previous" ] && [ "$previous" != "$APP_IMAGE" ]; then
  echo "vuelvo a $previous" >&2
  export APP_IMAGE="$previous"
  docker compose up -d
  wait_healthy || echo "la imagen anterior tampoco está healthy" >&2
else
  echo "no hay imagen anterior válida a la que volver" >&2
fi
exit 1