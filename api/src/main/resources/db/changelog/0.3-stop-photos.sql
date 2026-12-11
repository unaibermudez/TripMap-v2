--liquibase formatted sql

--changeset tripmap:0.3-stop-photos
-- Temporal hasta M5: las fotos aún no tienen tabla y viajan en el documento
-- del itinerario como una lista JSON por parada. Con la tabla `photo` (M5)
-- esta columna se migra a ella y se elimina.
ALTER TABLE stop ADD COLUMN photos jsonb NOT NULL DEFAULT '[]'::jsonb;
