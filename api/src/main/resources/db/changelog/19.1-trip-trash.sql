--liquibase formatted sql

--changeset tripmap:19.1-trip-trash
-- La papelera: con fecha, el viaje está borrado y se puede recuperar hasta que se purga (TripTrash). La versión
-- anterior de la API arranca con la columna y la ignora: enseñaría esos viajes otra vez, pero ya privados.
ALTER TABLE trip ADD COLUMN deleted_at timestamptz;
CREATE INDEX trip_deleted_at_idx ON trip (deleted_at) WHERE deleted_at IS NOT NULL;
