--liquibase formatted sql

--changeset tripmap:2.8-islandia-description
-- Corrección de datos, no un slice: el viaje se sembró antes de que la semilla trajera
-- descripción y ninguna cuenta puede editarlo. Solo si sigue vacía.
UPDATE trip
SET description = 'La vuelta a la isla en once días, con una tienda de campaña sobre el techo del Jeep: de Þingvellir y Gullfoss a la despedida en Reikiavik.',
    version = version + 1,
    updated_at = now()
WHERE slug = 'islandia-2026' AND description IS NULL;
