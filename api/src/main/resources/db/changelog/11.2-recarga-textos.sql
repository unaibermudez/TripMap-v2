--liquibase formatted sql

--changeset tripmap:11.2-recarga-textos
-- Correcciones de datos y de redacción en nueve itinerarios. Como en 11.1, se borran los del
-- catálogo y el arranque los vuelve a crear con el mismo slug; las copias de otros conservan lo suyo.
DELETE FROM trip
WHERE owner_id = '00000000-0000-0000-0000-000000000001'
  AND slug IN ('dolomitas-5-dias', 'oeste-eeuu-15-dias', 'noruega-14-dias', 'australia-16-dias',
               'namibia-12-dias', 'escocia-9-dias', 'pirineos-8-dias', 'marruecos-10-dias',
               'nueva-zelanda-15-dias');
