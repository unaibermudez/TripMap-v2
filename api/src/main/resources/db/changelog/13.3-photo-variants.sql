--liquibase formatted sql

--changeset tripmap:13.3-photo-variants
-- Lanza una vez, tras desplegar, el relleno de las variantes de 800 y 1200 px de
-- las fotos que ya había. Para repetirlo basta con insertar la misma fila.
INSERT INTO job (type, payload, run_after) VALUES ('media.variants', '{}', now() + interval '1 minute');
