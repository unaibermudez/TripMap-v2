--liquibase formatted sql

--changeset tripmap:17.1-photo-access
-- En qué viajes está una foto se mira en cada petición a /media (PhotoReferences.tripsWith), buscando su
-- `src` dentro del jsonb. Sin fastupdate, para que ninguna lectura pague el repaso de la lista pendiente.
CREATE INDEX stop_photos_idx ON stop USING gin (photos jsonb_path_ops) WITH (fastupdate = off);
