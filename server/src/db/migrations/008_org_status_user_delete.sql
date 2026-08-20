-- ============================================================
-- 008_org_status_user_delete.sql — Baja de organizaciones y supresión de cuentas
--
-- Dos operaciones que faltaban en el panel de plataforma, y que no son simétricas.
--
-- ORGANIZACIÓN SUSPENDIDA: se corta el acceso, se conservan los registros. Es la
-- decisión correcta cuando un cliente deja de pagar o cierra: el registro de
-- jornada de sus trabajadores sigue siendo obligatorio 4 años y no puede
-- desaparecer porque se cancele una suscripción. Nadie de esa organización puede
-- entrar, ni siquiera su administrador; el superadmin sigue viéndolo todo y puede
-- emitir los informes que la Inspección pida.
--
-- CUENTA SUPRIMIDA: aquí no cabe un DELETE de verdad, y conviene decir por qué.
-- audit_logs referencia a users con ON DELETE RESTRICT, y ese rastro es
-- justamente lo que no debe poder borrarse. Como toda cuenta nace con un asiento
-- de auditoría («alta de usuario»), ninguna cuenta es físicamente borrable —y eso
-- es una propiedad deseada, no un obstáculo a sortear.
--
-- Así que «eliminar» significa: credencial destruida, sesiones revocadas, correo
-- liberado para poder reutilizarlo, y estado 'deleted' —irreversible—. El nombre y
-- el NIF permanecen mientras el registro de jornada siga vivo, porque el art. 34.9
-- exige que ese registro sea atribuible a una persona identificada; cuando la
-- purga de retención (004) se lleva los marcajes de más de 4 años, se puede
-- anonimizar la ficha. Si la cuenta nunca fichó, no hay registro que preservar y
-- los datos personales se van en el mismo acto.
-- ============================================================

ALTER TABLE organizations
    ADD COLUMN status           TEXT NOT NULL DEFAULT 'active',
    ADD COLUMN suspended_at     TIMESTAMPTZ,
    ADD COLUMN suspended_reason TEXT;

ALTER TABLE organizations
    ADD CONSTRAINT organizations_status_check
    CHECK (status IN ('active', 'suspended'));

-- Coherencia: si está suspendida, consta desde cuándo y por qué.
ALTER TABLE organizations
    ADD CONSTRAINT organizations_suspension_consistent
    CHECK (
        (status = 'active'    AND suspended_at IS NULL AND suspended_reason IS NULL)
        OR
        (status = 'suspended' AND suspended_at IS NOT NULL AND suspended_reason IS NOT NULL)
    );

CREATE INDEX idx_organizations_status ON organizations(status);

-- ---------- Estado 'deleted' en usuarios ----------
ALTER TABLE users DROP CONSTRAINT users_status_check;
ALTER TABLE users
    ADD CONSTRAINT users_status_check
    CHECK (status IN ('invited', 'active', 'disabled', 'deleted'));

ALTER TABLE users
    ADD COLUMN deleted_at TIMESTAMPTZ,
    -- Correo original, para poder responder a una reclamación posterior sin
    -- reconstruirlo desde la auditoría. Se vacía junto con el resto de los datos
    -- personales cuando ya no hay registro que conservar.
    ADD COLUMN deleted_email TEXT;

ALTER TABLE users
    ADD CONSTRAINT users_deletion_consistent
    CHECK ((status = 'deleted') = (deleted_at IS NOT NULL));

-- Una cuenta suprimida no vuelve: la reactivación solo aplica a 'disabled'.
COMMENT ON COLUMN users.deleted_at IS
    'Supresión irreversible: credencial destruida y correo liberado. El nombre y el NIF se conservan mientras exista registro de jornada dentro del plazo legal.';
