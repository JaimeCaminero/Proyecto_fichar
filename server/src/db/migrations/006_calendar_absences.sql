-- ============================================================
-- 006_calendar_absences.sql — Calendario laboral y ausencias
--
-- Sin esto, la jornada prevista de un mes se calculaba contando de lunes a
-- viernes y punto. Cualquier cifra de exceso o defecto de jornada era falsa en
-- todo mes con festivo o con vacaciones, y sobre esa cifra se apoya el cálculo
-- de horas extraordinarias del art. 35.5 ET, que tiene consecuencias en nómina.
--
-- Es requisito previo del registro de horas extraordinarias: no se puede afirmar
-- que alguien ha excedido su jornada sin saber qué días le tocaba trabajar.
-- ============================================================

-- ---------- Calendario laboral de cada organización ----------
-- El calendario es de la organización, no global: los festivos autonómicos y
-- locales dependen del centro de trabajo, y dos clientes de la misma plataforma
-- pueden estar en provincias distintas.
CREATE TABLE holidays (
    id          BIGSERIAL PRIMARY KEY,
    org_id      BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    day         DATE NOT NULL,
    name        TEXT NOT NULL,
    -- Solo informativo: sirve para que la administración sepa de dónde salió cada
    -- fecha cuando revise el calendario.
    scope       TEXT NOT NULL DEFAULT 'nacional'
                CHECK (scope IN ('nacional', 'autonomico', 'local')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT holidays_unique_day UNIQUE (org_id, day)
);

CREATE INDEX idx_holidays_org_day ON holidays(org_id, day);

-- ---------- Ausencias ----------
-- Vacaciones, bajas y permisos. Un día de ausencia no es un día laborable, así
-- que no cuenta en la jornada prevista ni genera defecto de horas.
CREATE TABLE absences (
    id          BIGSERIAL PRIMARY KEY,
    org_id      BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    kind        TEXT NOT NULL
                CHECK (kind IN ('vacaciones', 'baja', 'permiso', 'otro')),
    start_day   DATE NOT NULL,
    end_day     DATE NOT NULL,
    note        TEXT,
    -- Quién la dio de alta. Se conserva aunque esa cuenta desaparezca.
    created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT absences_range CHECK (end_day >= start_day)
);

CREATE INDEX idx_absences_user_range ON absences(user_id, start_day, end_day);
CREATE INDEX idx_absences_org ON absences(org_id, start_day);

-- ---------- Días de la semana que se trabajan ----------
-- Casi toda la plantilla trabaja de lunes a viernes, pero hay jornadas de 6 días
-- y turnos rotativos. Se guarda como número de días para no complicar el modelo:
-- la jornada diaria ordinaria sale de weekly_hours / workdays_per_week.
ALTER TABLE organizations
    ADD COLUMN workdays_per_week SMALLINT NOT NULL DEFAULT 5
        CONSTRAINT organizations_workdays_range CHECK (workdays_per_week BETWEEN 1 AND 7);

-- Tope anual de horas extraordinarias (art. 35.2 ET: 80 horas al año, sin contar
-- las compensadas con descanso ni las de fuerza mayor). Se deja configurable
-- porque el convenio puede fijar otro y porque conviene poder avisar antes.
ALTER TABLE organizations
    ADD COLUMN overtime_yearly_cap SMALLINT NOT NULL DEFAULT 80
        CONSTRAINT organizations_overtime_cap_range CHECK (overtime_yearly_cap BETWEEN 0 AND 400);
