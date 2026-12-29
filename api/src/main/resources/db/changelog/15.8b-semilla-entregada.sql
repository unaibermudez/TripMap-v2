--liquibase formatted sql

--changeset tripmap:15.8b-semilla-entregada
-- Semillas que ya tienen otro dueño: el cargador no las vuelve a crear aunque su dueño las
-- borre. En una base nueva el viaje aún no existe al pasar por aquí y la tabla queda vacía.
CREATE TABLE seed_handover (
    slug text PRIMARY KEY
);

INSERT INTO seed_handover (slug)
SELECT slug FROM trip
WHERE slug = 'islandia-2026'
  AND owner_id <> '00000000-0000-0000-0000-000000000001';
