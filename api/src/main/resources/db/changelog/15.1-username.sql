--liquibase formatted sql

--changeset tripmap:15.1-username
-- Todos los usernames, en uso o ya cambiados: la clave primaria hace que cada uno sea de una sola
-- cuenta, y el CHECK, al admitir solo minúsculas, que `Unai` y `unai` no puedan ser dos.
CREATE TABLE username_claim (
    username   varchar(20) PRIMARY KEY
               CHECK (length(username) >= 3 AND username ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    user_id    uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    -- false: se pidió al registrarse con un correo que ya tenía cuenta y nunca se ha usado
    -- (ver AuthService.register). Queda apartado para esa cuenta.
    used       boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- Destino de la FK compuesta de app_user.
    CONSTRAINT username_claim_username_user_key UNIQUE (username, user_id)
);
CREATE INDEX username_claim_user_id_idx ON username_claim (user_id);

-- Null en las cuentas que ya existen y en las que entran con Google: los eligen después.
ALTER TABLE app_user
    ADD COLUMN username varchar(20),
    ADD COLUMN display_name varchar(50),
    -- El username de una cuenta siempre es uno de los suyos.
    ADD CONSTRAINT app_user_username_claim_fkey
        FOREIGN KEY (username, id) REFERENCES username_claim (username, user_id);
CREATE UNIQUE INDEX app_user_username_key ON app_user (username);

--changeset tripmap:15.1-autor-tripmap
-- El autor de las semillas. Los viajes no cambian de dueño.
INSERT INTO username_claim (username, user_id, used)
SELECT 'tripmap', id, true FROM app_user WHERE id = '00000000-0000-0000-0000-000000000001';

UPDATE app_user SET username = 'tripmap', display_name = 'TripMap'
WHERE id = '00000000-0000-0000-0000-000000000001';
