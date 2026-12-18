--liquibase formatted sql

--changeset tripmap:6.4b-stop-proposal-stop
-- La parada que creó una propuesta aceptada. Sirve para colocar las siguientes
-- en orden cronológico; si la parada se borra del itinerario, queda nula.
ALTER TABLE stop_proposal ADD COLUMN stop_id uuid REFERENCES stop (id) ON DELETE SET NULL;
