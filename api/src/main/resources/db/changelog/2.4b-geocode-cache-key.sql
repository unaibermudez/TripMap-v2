--liquibase formatted sql

--changeset tripmap:2.4b-geocode-cache-key
-- La clave pasa a ser solo la consulta: se guarda siempre el máximo de resultados y se recorta al
-- devolver. La caché se puede regenerar, así que se vacía en vez de migrar filas por límite.
TRUNCATE TABLE geocode_cache;
ALTER TABLE geocode_cache DROP CONSTRAINT geocode_cache_pkey;
ALTER TABLE geocode_cache DROP COLUMN result_limit;
ALTER TABLE geocode_cache ADD PRIMARY KEY (query);
CREATE INDEX geocode_cache_created_at ON geocode_cache (created_at);
