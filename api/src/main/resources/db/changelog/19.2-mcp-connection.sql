--liquibase formatted sql

--changeset tripmap:19.2-mcp-connection
-- Asistentes conectados por MCP (ADR 0011). De los códigos y los tokens solo se
-- guarda el SHA-256 en hexadecimal.
CREATE TABLE mcp_connection (
    id           uuid PRIMARY KEY,
    user_id      uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    client_id    text NOT NULL,
    client_name  text NOT NULL,
    can_publish  boolean NOT NULL,
    can_delete   boolean NOT NULL,
    created_at   timestamptz NOT NULL,
    last_used_at timestamptz,
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz
);
CREATE INDEX mcp_connection_user_idx ON mcp_connection (user_id);
CREATE INDEX mcp_connection_expires_idx ON mcp_connection (expires_at);

-- Que un token valga depende también de su conexión: revocarla no toca sus tokens.
CREATE TABLE mcp_token (
    id            uuid PRIMARY KEY,
    connection_id uuid NOT NULL REFERENCES mcp_connection (id) ON DELETE CASCADE,
    kind          varchar(10) NOT NULL CHECK (kind IN ('ACCESS', 'REFRESH')),
    token_hash    varchar(64) NOT NULL UNIQUE,
    created_at    timestamptz NOT NULL,
    expires_at    timestamptz NOT NULL,
    -- Solo en los refresh: cuándo se cambió por otro.
    rotated_at    timestamptz
);
CREATE INDEX mcp_token_connection_idx ON mcp_token (connection_id);
CREATE INDEX mcp_token_expires_idx ON mcp_token (expires_at);

-- Un permiso ya aprobado, a la espera de que el cliente canjee su código.
-- connection_id es la conexión que salió de él: si tiene, el código ya se usó.
CREATE TABLE mcp_authorization (
    id             uuid PRIMARY KEY,
    user_id        uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    client_id      text NOT NULL,
    client_name    text NOT NULL,
    redirect_uri   text NOT NULL,
    code_challenge text NOT NULL,
    code_hash      varchar(64) NOT NULL UNIQUE,
    can_publish    boolean NOT NULL,
    can_delete     boolean NOT NULL,
    created_at     timestamptz NOT NULL,
    expires_at     timestamptz NOT NULL,
    connection_id  uuid REFERENCES mcp_connection (id) ON DELETE CASCADE
);
CREATE INDEX mcp_authorization_user_idx ON mcp_authorization (user_id);
CREATE INDEX mcp_authorization_connection_idx ON mcp_authorization (connection_id);
CREATE INDEX mcp_authorization_expires_idx ON mcp_authorization (expires_at);
