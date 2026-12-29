--liquibase formatted sql

--changeset tripmap:15.8-islandia-autor
-- Islandia pasa de la cuenta de las semillas a la de su autor, y cuenta en su cuota. En una
-- base sin ese usuario o sin el viaje no hace nada.
WITH movido AS (
    UPDATE trip SET owner_id = u.id
    FROM app_user u
    WHERE trip.slug = 'islandia-2026'
      AND trip.owner_id = '00000000-0000-0000-0000-000000000001'
      AND u.username = 'unaibermudez'
    RETURNING trip.owner_id
)
INSERT INTO user_quota (user_id, trips_used)
SELECT owner_id, 1 FROM movido
ON CONFLICT (user_id) DO UPDATE SET trips_used = user_quota.trips_used + 1;
