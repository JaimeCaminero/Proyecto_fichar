-- ============================================================
-- 002_password_resets.sql — Restablecimiento de contraseña
--
-- Sin esto, una persona que olvidaba su contraseña quedaba bloqueada de forma
-- permanente: el reenvío de invitación solo funciona con usuarios en estado
-- 'invited', y no había ninguna otra vía de recuperación.
--
-- Mismo modelo que invite_tokens (token aleatorio guardado hasheado en SHA-256,
-- un solo uso), pero con caducidad corta: 2 horas.
-- ============================================================

CREATE TABLE password_resets (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  TEXT NOT NULL UNIQUE,             -- SHA-256 hex del token
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ,                      -- NULL = no usado
    -- Quién lo originó: NULL si lo pidió la propia persona ("he olvidado mi
    -- contraseña"), o el id del administrador que lo emitió desde el panel.
    issued_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_password_resets_user ON password_resets(user_id);
-- Para la limpieza periódica de tokens caducados.
CREATE INDEX idx_password_resets_expires ON password_resets(expires_at);
