--liquibase formatted sql

--changeset tripmap:0.2-postgis
CREATE EXTENSION IF NOT EXISTS postgis;

--changeset tripmap:0.2-app-user
CREATE TABLE app_user (
    id                uuid PRIMARY KEY,
    email             varchar(320) NOT NULL,
    password_hash     varchar(255),
    role              varchar(16) NOT NULL CHECK (role IN ('USER', 'ADMIN')),
    email_verified_at timestamptz,
    disabled_at       timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now()
);
-- El email es único sin distinguir mayúsculas.
CREATE UNIQUE INDEX app_user_email_key ON app_user (lower(email));

--changeset tripmap:0.2-trip
CREATE TABLE trip (
    id             uuid PRIMARY KEY,
    owner_id       uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    slug           varchar(120) NOT NULL UNIQUE,
    title          varchar(200) NOT NULL,
    description    text,
    kind           varchar(16) NOT NULL CHECK (kind IN ('JOURNEY', 'TEMPLATE')),
    start_date     date,
    visibility     varchar(16) NOT NULL CHECK (visibility IN ('PRIVATE', 'LINK', 'PUBLIC')),
    featured       boolean NOT NULL DEFAULT false,
    cover_photo_id uuid,
    source_trip_id uuid,
    version        bigint NOT NULL DEFAULT 0,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trip_owner_id_idx ON trip (owner_id);

--changeset tripmap:0.2-chapter
CREATE TABLE chapter (
    id       uuid PRIMARY KEY,
    trip_id  uuid NOT NULL REFERENCES trip (id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position >= 0),
    title    varchar(200) NOT NULL,
    subtitle varchar(200),
    color    varchar(7) NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
    -- Diferida para poder reordenar los capítulos en una sola transacción.
    CONSTRAINT chapter_trip_position_key UNIQUE (trip_id, position) DEFERRABLE INITIALLY DEFERRED,
    -- Destino de la FK compuesta de stop: la parada y su capítulo son del mismo viaje.
    CONSTRAINT chapter_id_trip_key UNIQUE (id, trip_id)
);

--changeset tripmap:0.2-stop
CREATE TABLE stop (
    id           uuid PRIMARY KEY,
    trip_id      uuid NOT NULL REFERENCES trip (id) ON DELETE CASCADE,
    chapter_id   uuid NOT NULL,
    position     integer NOT NULL CHECK (position >= 0),
    slug         varchar(120) NOT NULL,
    name         varchar(200) NOT NULL,
    title        varchar(200) NOT NULL,
    country      varchar(2) NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
    point        geography(Point, 4326) NOT NULL,
    day_start    integer NOT NULL CHECK (day_start >= 1),
    day_end      integer,
    body         text NOT NULL DEFAULT '',
    arrival_mode varchar(16) CHECK (arrival_mode IN ('BUS', 'TRAIN', 'CAR', 'BOAT', 'PLANE', 'FOOT')),
    -- Puntos de paso para corregir la curva del tramo, en orden.
    arrival_via  geography(MultiPoint, 4326),
    CONSTRAINT stop_days_check CHECK (day_end IS NULL OR day_end >= day_start),
    CONSTRAINT stop_chapter_fk FOREIGN KEY (chapter_id, trip_id)
        REFERENCES chapter (id, trip_id) ON DELETE CASCADE,
    CONSTRAINT stop_trip_position_key UNIQUE (trip_id, position) DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT stop_trip_slug_key UNIQUE (trip_id, slug) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX stop_chapter_id_idx ON stop (chapter_id);

--changeset tripmap:0.2-route-segment
CREATE TABLE route_segment (
    stop_id     uuid PRIMARY KEY REFERENCES stop (id) ON DELETE CASCADE,
    geometry    geography(LineString, 4326) NOT NULL,
    distance_m  double precision,
    duration_s  integer,
    source      varchar(16) NOT NULL CHECK (source IN ('SPLINE', 'ARC', 'OSRM')),
    input_hash  varchar(64) NOT NULL,
    computed_at timestamptz NOT NULL DEFAULT now()
);

--changeset tripmap:0.2-seed-author
-- El autor de la aplicación: dueño de los viajes que se cargan desde la v1.
-- Sin contraseña hasta que exista el registro (M1).
INSERT INTO app_user (id, email, role, email_verified_at)
VALUES ('00000000-0000-0000-0000-000000000001', 'autor@tripmap.local', 'ADMIN', now());
