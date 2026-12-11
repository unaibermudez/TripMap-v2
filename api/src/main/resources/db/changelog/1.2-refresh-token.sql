--liquibase formatted sql

--changeset tripmap:1.2-refresh-token
-- Un refresh por fila; los de una misma sesión comparten family_id. Del token
-- solo se guarda el SHA-256 en hexadecimal. family_expires_at es la vida
-- absoluta de la sesión: ninguna rotación la alarga.
CREATE TABLE refresh_token (
    id                uuid PRIMARY KEY,
    user_id           uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    token_hash        varchar(64) NOT NULL UNIQUE,
    family_id         uuid NOT NULL,
    family_expires_at timestamptz NOT NULL,
    expires_at        timestamptz NOT NULL,
    created_at        timestamptz NOT NULL,
    revoked_at        timestamptz,
    replaced_by       uuid REFERENCES refresh_token (id) ON DELETE SET NULL,
    CHECK (expires_at <= family_expires_at)
);
CREATE INDEX refresh_token_family_idx ON refresh_token (family_id);
CREATE INDEX refresh_token_user_idx ON refresh_token (user_id);
CREATE INDEX refresh_token_expires_idx ON refresh_token (expires_at);
