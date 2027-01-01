--liquibase formatted sql

--changeset tripmap:19.5-trip-withdrawn
-- Cuándo retiró un administrador el viaje (AdminTripController). Con fecha, no puede salir de privado. Los retirados
-- antes de esta columna no se distinguen de los que su dueño dejó privados, así que se quedan sin marca. La versión
-- anterior de la aplicación la ignora: sus UPDATE no la tocan y sus altas la dejan nula.
ALTER TABLE trip ADD COLUMN withdrawn_at timestamptz;
CREATE INDEX trip_withdrawn_at_idx ON trip (withdrawn_at) WHERE withdrawn_at IS NOT NULL;
