--liquibase formatted sql

--changeset tripmap:1.3-user-identity
-- Cuentas externas vinculadas a un usuario. Se buscan por (provider, subject),
-- nunca por email: el email de Google puede cambiar y el sub no.
CREATE TABLE user_identity (
    id              uuid PRIMARY KEY,
    user_id         uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    provider        varchar(16) NOT NULL CHECK (provider IN ('GOOGLE')),
    subject         varchar(255) NOT NULL,
    email_at_signup varchar(320),
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, subject)
);
CREATE INDEX user_identity_user_idx ON user_identity (user_id);
