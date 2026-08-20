-- ============================================================
-- 005_shift_limit.sql — Límite de jornada y cierre automático
--
-- Problema real: una jornada que nadie cierra sigue contando indefinidamente. Se
-- detectó una de 52 horas. Un registro así es un dato falso en el documento que
-- se entrega a la Inspección.
--
-- IMPORTANTE — dos conceptos que NO se deben confundir:
--
--   users.weekly_hours   Jornada CONTRATADA. Sirve para calcular el saldo y, en
--                        su día, las horas extraordinarias. La fija la empresa.
--
--   max_shift_hours      LÍMITE DE SEGURIDAD de un tramo abierto. Solo existe
--                        para detectar un marcaje de salida olvidado.
--
-- Cerrar al alcanzar la jornada contratada falsearía el registro A LA BAJA:
-- quien tenga 8 h contratadas y trabaje 9 h 30 con horas extra vería su registro
-- cortado en 8 h, que es justo el abuso que el art. 34.9 ET pretende evitar. Por
-- eso el límite es un tope alto (12 h por defecto), no la jornada normal.
--
-- El 12 no es arbitrario: el art. 34.3 ET exige 12 horas de descanso entre el fin
-- de una jornada y el inicio de la siguiente, así que un tramo de más de 12 horas
-- seguidas es, salvo excepciones, materialmente imposible.
-- ============================================================

ALTER TABLE organizations
    -- Tope por defecto de la organización, en horas.
    ADD COLUMN max_shift_hours NUMERIC(4,2) NOT NULL DEFAULT 12.00
        CONSTRAINT organizations_max_shift_range CHECK (max_shift_hours > 0 AND max_shift_hours <= 24),
    -- Se puede desactivar: hay sectores con guardias donde la empresa preferirá
    -- revisar a mano antes que dejar que el sistema cierre nada.
    ADD COLUMN auto_close_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE users
    -- Excepción para una persona concreta (guardias, turnos partidos largos).
    -- NULL = se aplica el de su organización.
    ADD COLUMN max_shift_hours NUMERIC(4,2)
        CONSTRAINT users_max_shift_range CHECK (max_shift_hours IS NULL
            OR (max_shift_hours > 0 AND max_shift_hours <= 24));

-- Nuevo origen de marcaje: 'auto'.
--
-- Se distingue de 'web' (fichado por la persona) y de 'correction' (declarado por
-- alguien). Un cierre automático NO es ninguna de las dos cosas: es una ESTIMACIÓN
-- del sistema, y el informe tiene que poder decirlo. Presentarlo como un fichaje
-- real sería afirmar algo que nadie ha registrado.
ALTER TABLE clock_events
    DROP CONSTRAINT clock_events_source_check;

ALTER TABLE clock_events
    ADD CONSTRAINT clock_events_source_check
        CHECK (source IN ('web', 'correction', 'auto'));

-- Para que el barrido periódico encuentre rápido el último marcaje de cada persona.
CREATE INDEX IF NOT EXISTS idx_clock_events_user_latest
    ON clock_events(user_id, event_time DESC, id DESC);
