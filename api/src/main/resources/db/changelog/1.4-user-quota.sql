--liquibase formatted sql

--changeset tripmap:1.4-user-quota
-- Lo gastado por cuenta. La fila se crea al primer uso; los límites no se
-- guardan aquí, son configuración (tripmap.quota.*).
CREATE TABLE user_quota (
    user_id     uuid PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    trips_used  bigint NOT NULL DEFAULT 0 CHECK (trips_used >= 0),
    photos_used bigint NOT NULL DEFAULT 0 CHECK (photos_used >= 0),
    bytes_used  bigint NOT NULL DEFAULT 0 CHECK (bytes_used >= 0)
);

-- Los viajes que ya existen cuentan.
INSERT INTO user_quota (user_id, trips_used)
SELECT owner_id, count(*) FROM trip GROUP BY owner_id;
