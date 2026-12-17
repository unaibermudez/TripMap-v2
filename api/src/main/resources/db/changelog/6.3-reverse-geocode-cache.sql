--liquibase formatted sql

--changeset tripmap:6.3-reverse-geocode-cache
-- Caché de la geocodificación inversa. La clave es la celda de 0,001 grados (redondeo del punto por 1000).
-- name nulo = Nominatim no conoce nada ahí (también se guarda, para no repetir la pregunta).
CREATE TABLE reverse_geocode_cache (
    lat_cell   integer     NOT NULL,
    lng_cell   integer     NOT NULL,
    name       text,
    country    char(2),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lat_cell, lng_cell)
);
