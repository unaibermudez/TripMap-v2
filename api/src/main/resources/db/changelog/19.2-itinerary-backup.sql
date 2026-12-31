--liquibase formatted sql

--changeset tripmap:19.2-itinerary-backup
-- La copia previa a lo que escribe un asistente (ADR 0011). El valor por defecto es constante,
-- así que añadir la columna no reescribe trip; y la versión anterior de la aplicación, que no
-- la conoce, sigue insertando viajes escritos por la persona.
ALTER TABLE trip ADD COLUMN last_written_by_assistant boolean NOT NULL DEFAULT false;

CREATE TABLE itinerary_backup (
    trip_id         uuid PRIMARY KEY REFERENCES trip (id) ON DELETE CASCADE,
    title           text NOT NULL,
    description     text,
    start_date      date,
    -- El ItineraryDocument entero. Sus fotos no cuentan como referencias: la copia no las retiene.
    itinerary       jsonb NOT NULL,
    saved_at        timestamptz NOT NULL,
    -- Hasta cuándo no la sustituye otra; nulo, la que deja una restauración, que no se protege.
    protected_until timestamptz
);
