--liquibase formatted sql

--changeset tripmap:6.4b-stop-proposal-stop
-- La parada que creó una propuesta aceptada. Sirve para colocar las siguientes
-- en orden cronológico; si la parada se borra del itinerario, queda nula.
ALTER TABLE stop_proposal ADD COLUMN stop_id uuid REFERENCES stop (id) ON DELETE SET NULL;
-- Las fotos de una propuesta aceptada que no cupieron en la parada (más de 50).
-- Las retiene del barrido de fotos mientras la parada exista.
ALTER TABLE stop_proposal ADD COLUMN unplaced_photo_ids uuid[] NOT NULL DEFAULT '{}';
-- El barrido pregunta por fotos sueltas: photo_ids && ARRAY[...].
CREATE INDEX stop_proposal_photos_idx ON stop_proposal USING gin (photo_ids);
CREATE INDEX stop_proposal_unplaced_idx ON stop_proposal USING gin (unplaced_photo_ids);
