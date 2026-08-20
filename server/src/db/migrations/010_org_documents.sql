-- ============================================================
-- 010_org_documents.sql — Archivo documental de la organización (art. 34.9 ET)
--
-- El art. 34.9 no se agota en registrar horas. Su primer párrafo dice que el
-- registro «se organizará y documentará» mediante negociación colectiva, acuerdo
-- de empresa o, en su defecto, decisión del empresario previa consulta con la
-- representación legal de los trabajadores. Es decir: existe un DOCUMENTO que
-- establece cómo se ficha en esa empresa, y es lo primero que pide una
-- inspección. Sin él, el registro puede ser impecable y el requerimiento seguir
-- incumplido.
--
-- Aquí también viven los pactos de horas complementarias del art. 12.5, que son
-- individuales y tienen que constar por escrito. Con esto, el aviso de
-- «complementarias sin pacto» deja de ser una sospecha del sistema y se puede
-- resolver adjuntando el papel.
--
-- Por qué el contenido va en la base y no en disco: la copia de seguridad de la
-- base es la que la empresa hace y verifica. Un fichero en el sistema de archivos
-- del servidor se queda fuera de esa copia sin que nadie se entere, y el día que
-- haga falta el documento no estará. A cambio se limita el tamaño a 10 MB, que
-- sobra para un acuerdo firmado y escaneado.
-- ============================================================

CREATE TABLE org_documents (
    id             BIGSERIAL PRIMARY KEY,
    org_id         BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,

    kind           TEXT NOT NULL
                   CHECK (kind IN (
                       'acuerdo_registro',        -- acuerdo/decisión que organiza el registro (art. 34.9)
                       'convenio',                -- convenio colectivo aplicable
                       'pacto_complementarias',   -- pacto individual de horas complementarias (art. 12.5)
                       'consulta_representacion', -- acta de la consulta a la representación legal
                       'instruccion_interna',     -- instrucciones de uso entregadas a la plantilla
                       'otro'
                   )),
    title          TEXT NOT NULL,
    filename       TEXT NOT NULL,
    mime_type      TEXT NOT NULL,
    byte_size      INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
    -- Huella del contenido: permite demostrar que el documento entregado a la
    -- Inspección es exactamente el que se archivó, sin depender de la confianza.
    sha256         TEXT NOT NULL,
    content        BYTEA NOT NULL,

    -- Vigencia. Un acuerdo sustituido NO se borra: se cierra. Lo que importa en
    -- una inspección es qué documento regía en el periodo que se revisa.
    effective_from DATE,
    effective_to   DATE,

    -- Solo para los pactos individuales (complementarias). NULL = documento de
    -- toda la organización.
    target_user_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,

    notes          TEXT,
    uploaded_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    archived_at    TIMESTAMPTZ,

    CONSTRAINT org_documents_dates CHECK (
        effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from
    ),
    -- Un pacto de complementarias sin saber de quién es no sirve para nada.
    CONSTRAINT org_documents_pact_needs_person CHECK (
        kind <> 'pacto_complementarias' OR target_user_id IS NOT NULL
    )
);

CREATE INDEX idx_org_documents_org  ON org_documents(org_id, kind);
CREATE INDEX idx_org_documents_user ON org_documents(target_user_id)
    WHERE target_user_id IS NOT NULL;

COMMENT ON TABLE org_documents IS
    'Documentación que organiza el registro de jornada (art. 34.9 ET) y pactos escritos asociados.';
