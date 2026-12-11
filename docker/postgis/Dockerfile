# PostgreSQL con PostGIS para amd64 y arm64. La imagen oficial postgis/postgis
# solo se publica para amd64 y la instancia de producción es ARM.
# Las versiones de estos ARG dan también la etiqueta de la imagen en
# .github/workflows/postgis-image.yml.
ARG PG_MAJOR=18
FROM postgres:${PG_MAJOR}-trixie

ARG POSTGIS_VERSION=3.7

# La imagen base ya trae configurado apt.postgresql.org, que publica PostGIS
# para las dos arquitecturas. Solo conserva la última versión menor de
# PostGIS: cuando salga la siguiente, este build falla hasta subir
# POSTGIS_VERSION, y así la etiqueta nunca miente sobre lo que lleva.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        "postgresql-${PG_MAJOR}-postgis-3=${POSTGIS_VERSION}.*" \
        "postgresql-${PG_MAJOR}-postgis-3-scripts=${POSTGIS_VERSION}.*" \
    && rm -rf /var/lib/apt/lists/*
