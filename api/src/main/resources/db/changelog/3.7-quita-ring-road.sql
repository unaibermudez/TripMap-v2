--liquibase formatted sql

--changeset tripmap:3.7-quita-ring-road
-- La primera plantilla fue «Ring Road en 8 días», que repetía Islandia: se sustituye por
-- «Dolomitas en 5 días». Es un arreglo de datos, no una slice. Las filas de capítulos,
-- paradas, tramos y enlaces caen por las FK en cascada; un duplicado ya hecho conserva su
-- contenido y solo pierde la referencia a la plantilla (source_trip_id no es una FK).
DELETE FROM trip
WHERE slug = 'ring-road-8-dias'
  AND owner_id = '00000000-0000-0000-0000-000000000001';
