--liquibase formatted sql

--changeset tripmap:3.2-share-link
-- Los enlaces compartidos de un viaje. Del token solo se guarda su SHA-256: la
-- dirección completa se enseña una vez, al crearla.
CREATE TABLE share_link (
    id         uuid PRIMARY KEY,
    trip_id    uuid NOT NULL REFERENCES trip (id) ON DELETE CASCADE,
    token_hash varchar(64) NOT NULL UNIQUE,
    -- Nulo si no caduca.
    expires_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX share_link_trip_id_idx ON share_link (trip_id);
