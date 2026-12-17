--liquibase formatted sql

--changeset tripmap:5.5-photo-orphans
-- Al borrar un viaje sus fotos no desaparecen: pasan a no tener viaje y el
-- barrido las encuentra, borra sus ficheros y devuelve la cuota.
ALTER TABLE photo ALTER COLUMN trip_id DROP NOT NULL;
ALTER TABLE photo DROP CONSTRAINT photo_trip_id_fkey;
ALTER TABLE photo ADD CONSTRAINT photo_trip_id_fkey FOREIGN KEY (trip_id) REFERENCES trip (id) ON DELETE SET NULL;
