-- ============================================================
-- 004_retention_purge.sql — Purga tras el plazo legal de conservación
--
-- Dos obligaciones que tiran en direcciones opuestas:
--   · Normativa laboral: conservar el registro de jornada 4 AÑOS.
--   · RGPD (art. 5.1.e): no conservarlo MÁS de lo necesario.
--
-- Hasta ahora solo se cumplía la primera: no había forma de borrar nada nunca.
--
-- El diseño clave: la garantía de los 4 años vive en la BASE DE DATOS, no en el
-- código. El trigger solo deja pasar un DELETE si se cumplen DOS condiciones a la
-- vez: que la sesión haya declarado explícitamente que está purgando, y que la
-- fila tenga más de 4 años. Así, un error en el código de aplicación —o alguien
-- con acceso a la base— no puede borrar un registro vigente.
-- ============================================================

-- Plazo mínimo intocable. Cambiar esto es cambiar el cumplimiento legal.
CREATE OR REPLACE FUNCTION fichaje_min_retention()
RETURNS interval LANGUAGE sql IMMUTABLE AS $$
    SELECT INTERVAL '4 years';
$$;

-- Sustituye a la función anterior, que prohibía todo sin excepción.
CREATE OR REPLACE FUNCTION forbid_clock_events_modification()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    purging text;
    row_time timestamptz;
BEGIN
    -- Un UPDATE nunca es admisible: el registro es inalterable, sin matices.
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION
            'clock_events y audit_logs son append-only: UPDATE está prohibido (registro inalterable, art. 34.9 ET)';
    END IF;

    -- `false` como segundo argumento: si la variable no está definida devuelve
    -- NULL en lugar de fallar, que es el caso normal de cualquier otra sesión.
    purging := current_setting('fichaje.purge', true);

    IF purging IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION
            'clock_events y audit_logs son append-only: DELETE solo se permite a la purga de retención';
    END IF;

    -- La marca temporal relevante según la tabla.
    IF TG_TABLE_NAME = 'clock_events' THEN
        row_time := OLD.event_time;
    ELSE
        row_time := OLD.created_at;
    END IF;

    IF row_time >= NOW() - fichaje_min_retention() THEN
        RAISE EXCEPTION
            'No se puede borrar un registro de menos de 4 años (conservación obligatoria): % es de %',
            TG_TABLE_NAME, row_time;
    END IF;

    RETURN OLD;
END;
$$;

-- ---------- Constancia de cada purga ----------
-- Lo que se borra deja de existir, así que la prueba de que el borrado fue
-- lícito es este registro: cuándo se hizo, con qué corte y cuántas filas cayeron.
-- Esta tabla no se purga nunca.
CREATE TABLE retention_purges (
    id                BIGSERIAL PRIMARY KEY,
    executed_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cutoff            TIMESTAMPTZ NOT NULL,      -- se borró lo anterior a esta fecha
    retention_months  INTEGER NOT NULL,          -- plazo aplicado
    clock_events      INTEGER NOT NULL DEFAULT 0,
    audit_logs        INTEGER NOT NULL DEFAULT 0,
    invite_tokens     INTEGER NOT NULL DEFAULT 0,
    password_resets   INTEGER NOT NULL DEFAULT 0,
    dry_run           BOOLEAN NOT NULL DEFAULT FALSE,
    note              TEXT
);

CREATE INDEX idx_retention_purges_executed ON retention_purges(executed_at DESC);

-- Los triggers existentes siguen apuntando a la misma función, ya reemplazada.
-- El de UPDATE se mantiene por claridad aunque la función lo rechace igual.
