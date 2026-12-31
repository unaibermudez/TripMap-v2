--liquibase formatted sql

--changeset tripmap:19.2-mcp-request
-- La fila nace como solicitud, sin cuenta ni código (ADR 0011). user_id lo pone la
-- primera cuenta que la abre; code_hash, aprobarla.
ALTER TABLE mcp_authorization
    ALTER COLUMN user_id DROP NOT NULL,
    ALTER COLUMN code_hash DROP NOT NULL,
    -- Lo que mandó el cliente, para devolvérselo igual.
    ADD COLUMN state text,
    ADD CONSTRAINT mcp_authorization_code_user_check CHECK (code_hash IS NULL OR user_id IS NOT NULL);
