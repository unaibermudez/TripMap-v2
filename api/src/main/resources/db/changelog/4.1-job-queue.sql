--liquibase formatted sql

--changeset tripmap:4.1-job-queue
-- Cola de trabajos en segundo plano. Un trabajo terminado se borra; el que
-- agota sus intentos se queda como DEAD para poder mirarlo.
CREATE TABLE job (
    id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type       varchar(64) NOT NULL,
    payload    jsonb       NOT NULL,
    status     varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'RUNNING', 'DEAD')),
    attempts   integer     NOT NULL DEFAULT 0,
    run_after  timestamptz NOT NULL DEFAULT now(),
    locked_at  timestamptz,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX job_claim_idx ON job (run_after, id) WHERE status <> 'DEAD';
