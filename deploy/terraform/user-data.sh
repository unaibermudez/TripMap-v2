#!/bin/bash
# Primer arranque de la instancia (cloud-init). Deja Docker, el directorio de
# la aplicación, el swap y el agente SSM listos. Su salida queda en
# /var/log/cloud-init-output.log.
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive

# Docker Engine y el plugin de compose, desde el repositorio oficial de Docker.
apt-get update
apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Rotación de logs: sin ella el disco de 20 GB se llena con los logs de los contenedores.
cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON
systemctl enable docker
systemctl restart docker

# CLI de AWS para el login en ECR durante el despliegue.
snap install aws-cli --classic

# Swap de 2 GB: con 2 GB de RAM, la JVM, PostGIS y Caddy van justos.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
swapon -a
echo 'vm.swappiness=10' > /etc/sysctl.d/99-tripmap.conf
sysctl --system

mkdir -p /opt/tripmap/backups

# Copia nocturna de PostgreSQL. El script llega con el despliegue
# (deploy/backup/pg-dump.sh); el temporizador solo lo lanza.
cat > /etc/systemd/system/tripmap-backup.service <<'UNIT'
[Unit]
Description=Volcado de PostgreSQL de TripMap
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
ExecStart=/opt/tripmap/backup/pg-dump.sh
UNIT
cat > /etc/systemd/system/tripmap-backup.timer <<'UNIT'
[Unit]
Description=Volcado diario de PostgreSQL de TripMap

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=15min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now tripmap-backup.timer

# El agente SSM viene en la AMI de Ubuntu como snap; se asegura que existe y que arranca.
snap list amazon-ssm-agent >/dev/null 2>&1 || snap install amazon-ssm-agent --classic
systemctl enable --now snap.amazon-ssm-agent.amazon-ssm-agent.service
