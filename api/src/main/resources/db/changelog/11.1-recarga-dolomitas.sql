--liquibase formatted sql

--changeset tripmap:11.1-recarga-dolomitas
-- «Dolomitas en 5 días» gana paradas, textos y fotos. El cargador de semillas no toca un viaje
-- que ya existe, así que se borra el del catálogo y el arranque lo vuelve a crear con el mismo
-- slug (Liquibase corre antes que el cargador). Como en 3.7, capítulos, paradas, tramos y
-- enlaces caen por las FK en cascada y un duplicado ya hecho conserva su contenido.
DELETE FROM trip
WHERE slug = 'dolomitas-5-dias'
  AND owner_id = '00000000-0000-0000-0000-000000000001';
