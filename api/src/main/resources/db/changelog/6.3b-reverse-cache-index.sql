--liquibase formatted sql

--changeset tripmap:6.3b-reverse-cache-index
-- La purga por TTL filtra por created_at.
CREATE INDEX reverse_geocode_cache_created_at_idx ON reverse_geocode_cache (created_at);
