-- ============================================================
-- 001_init.sql — Esquema inicial del sistema de control horario
-- Normativa: RD-ley 8/2019 (art. 34.9 ET), RGPD/AEPD
-- ============================================================

CREATE EXTENSION IF NOT EXISTS citext;

-- ---------- Organizaciones ----------
CREATE TABLE organizations (
    id            BIGSERIAL PRIMARY KEY,
    name          TEXT NOT NULL,                -- Nombre comercial
    legal_name    TEXT NOT NULL,                -- Razón social
    cif           TEXT NOT NULL,                -- CIF
    ccc           TEXT NOT NULL DEFAULT '',     -- Código de Cuenta de Cotización
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT organizations_cif_unique UNIQUE (cif)
);

-- ---------- Usuarios ----------
-- roles: superadmin (gestiona organizaciones), admin (gestiona su org), employee
CREATE TABLE users (
    id             BIGSERIAL PRIMARY KEY,
    org_id         BIGINT REFERENCES organizations(id) ON DELETE RESTRICT,
    email          CITEXT NOT NULL UNIQUE,
    full_name      TEXT NOT NULL,
    nif_nie        TEXT NOT NULL DEFAULT '',
    contract_type  TEXT NOT NULL DEFAULT 'Tiempo completo',
    weekly_hours   NUMERIC(5,2) NOT NULL DEFAULT 40.00,  -- jornada teórica semanal
    role           TEXT NOT NULL DEFAULT 'employee'
                   CHECK (role IN ('superadmin', 'admin', 'employee')),
    password_hash  TEXT,                          -- NULL hasta aceptar invitación
    status         TEXT NOT NULL DEFAULT 'invited'
                   CHECK (status IN ('invited', 'active', 'disabled')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT superadmin_without_org CHECK (
        (role = 'superadmin' AND org_id IS NULL) OR (role <> 'superadmin' AND org_id IS NOT NULL)
    )
);
CREATE INDEX idx_users_org ON users(org_id);

-- ---------- Tokens de invitación (un solo uso, 72h, hasheados SHA-256) ----------
CREATE TABLE invite_tokens (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT NOT NULL UNIQUE,             -- SHA-256 hex del token
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ,                      -- NULL = no usado
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_invite_tokens_user ON invite_tokens(user_id);

-- ---------- Eventos de fichaje (APPEND-ONLY) ----------
-- PROHIBIDO UPDATE/DELETE: ver triggers más abajo.
-- event_time  : instante efectivo del marcaje. En fichajes normales lo fija el
--               servidor con NOW(); en correcciones lo fija el admin (queda auditado).
-- recorded_at : instante en que la fila se creó, SIEMPRE NOW() del servidor.
CREATE TABLE clock_events (
    id                 BIGSERIAL PRIMARY KEY,
    org_id             BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    user_id            BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    type               TEXT NOT NULL
                       CHECK (type IN ('in', 'pause_start', 'pause_end', 'out')),
    event_time         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    recorded_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source             TEXT NOT NULL DEFAULT 'web'
                       CHECK (source IN ('web', 'correction')),
    corrects_event_id  BIGINT REFERENCES clock_events(id) ON DELETE RESTRICT,
    ip                 INET,
    user_agent         TEXT
);
CREATE INDEX idx_clock_events_user_time ON clock_events(user_id, event_time);
CREATE INDEX idx_clock_events_org_time  ON clock_events(org_id, event_time);

-- Bloqueo de UPDATE/DELETE a nivel de base de datos (inalterabilidad legal)
CREATE OR REPLACE FUNCTION forbid_clock_events_modification()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'clock_events es append-only: UPDATE y DELETE están prohibidos (registro inalterable, art. 34.9 ET)';
END;
$$;

CREATE TRIGGER trg_clock_events_no_update
BEFORE UPDATE ON clock_events
FOR EACH ROW EXECUTE FUNCTION forbid_clock_events_modification();

CREATE TRIGGER trg_clock_events_no_delete
BEFORE DELETE ON clock_events
FOR EACH ROW EXECUTE FUNCTION forbid_clock_events_modification();

-- ---------- Registro de auditoría ----------
-- Toda acción sensible (correcciones, altas/bajas de usuarios, etc.)
CREATE TABLE audit_logs (
    id             BIGSERIAL PRIMARY KEY,
    org_id         BIGINT REFERENCES organizations(id) ON DELETE RESTRICT,
    actor_user_id  BIGINT REFERENCES users(id) ON DELETE RESTRICT,  -- quién lo hizo
    target_user_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,  -- sobre quién recae
    action         TEXT NOT NULL,          -- p.ej. 'correction_add', 'user_create'
    entity         TEXT,                   -- p.ej. 'clock_event', 'user'
    entity_id      BIGINT,
    old_value      JSONB,
    new_value      JSONB,
    reason         TEXT,                   -- OBLIGATORIO en correcciones (validado en app)
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_logs_org ON audit_logs(org_id, created_at);

-- Los logs de auditoría tampoco se modifican ni borran
CREATE TRIGGER trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION forbid_clock_events_modification();

CREATE TRIGGER trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION forbid_clock_events_modification();

-- ---------- Sesiones (connect-pg-simple) ----------
CREATE TABLE IF NOT EXISTS "session" (
    "sid"    varchar NOT NULL COLLATE "default",
    "sess"   json    NOT NULL,
    "expire" timestamp(6) NOT NULL,
    CONSTRAINT "session_pkey" PRIMARY KEY ("sid")
);
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
