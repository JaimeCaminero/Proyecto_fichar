-- ============================================================
-- 007_worker_rep.sql — Rol de representante legal de los trabajadores
--
-- Art. 34.9 ET: el registro «permanecerá a disposición de las personas
-- trabajadoras, DE SUS REPRESENTANTES LEGALES y de la Inspección de Trabajo y
-- Seguridad Social». Hasta ahora solo existían superadmin, admin y employee, así
-- que ese acceso simplemente no se podía dar.
--
-- Alcance elegido: LECTURA de la plantilla de su organización. Ve los totales
-- mensuales, las horas extraordinarias y las incidencias de cada persona, y puede
-- abrir el detalle diario. No puede fichar por nadie, ni subsanar, ni dar de alta
-- o de baja, ni tocar los ajustes.
--
-- Por qué ese alcance y no solo datos agregados: la función del representante es
-- vigilar que no haya exceso de jornada ni horas extraordinarias irregulares, y
-- eso no se puede comprobar sobre una media. La ley reconoce el acceso sin
-- precisar el alcance y suele fijarlo el convenio, así que:
--   · el acceso es de solo lectura y está limitado a su organización;
--   · CADA consulta queda registrada en la auditoría (art. 5.1.f RGPD:
--     trazabilidad de los accesos a datos personales de terceros);
--   · se puede desactivar por organización si el convenio lo limita.
-- ============================================================

ALTER TABLE users
    DROP CONSTRAINT users_role_check;

ALTER TABLE users
    ADD CONSTRAINT users_role_check
        CHECK (role IN ('superadmin', 'admin', 'employee', 'worker_rep'));

-- El representante pertenece a una organización, igual que el admin y el
-- empleado. La restricción existente ya lo exige para todo lo que no sea
-- superadmin, así que no hay que tocarla.

ALTER TABLE organizations
    -- Si el convenio no reconoce ese acceso, la organización lo desactiva y sus
    -- representantes dejan de poder consultar (mantienen su cuenta y su fichaje).
    ADD COLUMN worker_rep_access BOOLEAN NOT NULL DEFAULT TRUE;

-- Índice para la pantalla de auditoría filtrada por accesos de representantes.
CREATE INDEX idx_audit_logs_action ON audit_logs(org_id, action, created_at DESC);
