--liquibase formatted sql

--changeset tripmap:6.4-stop-proposal
-- Las paradas que propone la importación de fotos. Un viaje tiene un solo lote
-- vivo (unique trip_id): generar de nuevo lo reutiliza. La posición y la hora de
-- las fotos son privadas, así que esto solo lo lee quien edita el viaje.
CREATE TABLE stop_proposal_batch (
    id          uuid        PRIMARY KEY,
    trip_id     uuid        NOT NULL UNIQUE REFERENCES trip (id) ON DELETE CASCADE,
    status      text        NOT NULL CHECK (status IN ('PENDING', 'READY', 'FAILED')),
    without_gps integer     NOT NULL DEFAULT 0,
    noise       integer     NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);

CREATE TABLE stop_proposal (
    id             uuid             PRIMARY KEY,
    batch_id       uuid             NOT NULL REFERENCES stop_proposal_batch (id) ON DELETE CASCADE,
    position       integer          NOT NULL,
    lat            double precision NOT NULL,
    lng            double precision NOT NULL,
    name           text,
    country        text,
    first_taken_at timestamp,
    last_taken_at  timestamp,
    photo_ids      uuid[]           NOT NULL,
    status         text             NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DISCARDED'))
);

CREATE INDEX stop_proposal_batch_idx ON stop_proposal (batch_id, position);
