--liquibase formatted sql

--changeset tripmap:2.4-geocode-cache
-- Caché permanente de Nominatim: su política de uso lo pide y evita repetir
-- consultas. La clave es la consulta normalizada (minúsculas, espacios
-- colapsados) más el límite pedido; el valor, los resultados ya mapeados
-- (también la lista vacía).
CREATE TABLE geocode_cache (
    query        text        NOT NULL,
    result_limit integer     NOT NULL,
    results      jsonb       NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (query, result_limit)
);
