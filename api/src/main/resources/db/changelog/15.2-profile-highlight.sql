--liquibase formatted sql

--changeset tripmap:15.2-profile-highlight
-- Los destacados que cada persona enseña en su perfil (no confundir con trip.featured, que es del
-- administrador). Las dos posiciones y las claves únicas impiden más de dos o repetidos.
CREATE TABLE profile_highlight (
    user_id  uuid     NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    position smallint NOT NULL CHECK (position IN (0, 1)),
    trip_id  uuid     NOT NULL REFERENCES trip (id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, position),
    CONSTRAINT profile_highlight_user_trip_key UNIQUE (user_id, trip_id)
);
CREATE INDEX profile_highlight_trip_id_idx ON profile_highlight (trip_id);
