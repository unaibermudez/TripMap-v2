--liquibase formatted sql

--changeset tripmap:7.1-route-cache
-- Caché permanente de OSRM: la misma pareja de puntos no se vuelve a pedir. La
-- clave es el hash de los puntos; sin coordenadas significa «no hay carretera».
CREATE TABLE route_cache (
    key         char(64)         PRIMARY KEY,
    coordinates jsonb,
    distance_m  double precision,
    duration_s  double precision,
    created_at  timestamptz      NOT NULL DEFAULT now()
);

-- Peticiones a OSRM por usuario y día. Lo que sale de la caché no cuenta.
CREATE TABLE route_usage (
    user_id  uuid    NOT NULL,
    day      date    NOT NULL,
    requests integer NOT NULL,
    PRIMARY KEY (user_id, day)
);
