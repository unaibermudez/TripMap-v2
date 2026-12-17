--liquibase formatted sql

--changeset tripmap:5.1-photo
-- Las fotos subidas. Los ficheros están en el almacén (S3) bajo photos/<id>/,
-- ya sin metadatos; la fecha y la posición del original se quedan aquí, en
-- privado, para proponer paradas (M6).
CREATE TABLE photo (
    id         uuid             PRIMARY KEY,
    trip_id    uuid             NOT NULL REFERENCES trip (id) ON DELETE CASCADE,
    owner_id   uuid             NOT NULL,
    width      integer          NOT NULL,
    height     integer          NOT NULL,
    bytes      bigint           NOT NULL,
    taken_at   timestamp,
    gps_lat    double precision,
    gps_lng    double precision,
    created_at timestamptz      NOT NULL DEFAULT now()
);

CREATE INDEX photo_trip_idx ON photo (trip_id);
