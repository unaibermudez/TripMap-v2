--liquibase formatted sql

--changeset tripmap:4.2-email-token
-- Tokens de un solo uso que van por correo: verificar el email y restablecer la
-- contraseña. Del token solo se guarda el SHA-256 en hexadecimal. Pedir uno
-- nuevo borra los anteriores sin usar del mismo propósito.
CREATE TABLE email_token (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    purpose    varchar(20) NOT NULL CHECK (purpose IN ('VERIFY_EMAIL', 'RESET_PASSWORD')),
    token_hash varchar(64) NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at    timestamptz
);
CREATE INDEX email_token_user_purpose_idx ON email_token (user_id, purpose);
CREATE INDEX email_token_expires_idx ON email_token (expires_at);
