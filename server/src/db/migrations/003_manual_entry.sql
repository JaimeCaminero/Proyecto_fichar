-- ============================================================
-- 003_manual_entry.sql — Registro manual de jornada
--
-- Permite dar de alta una jornada completa (entrada, pausa de comida y salida)
-- en un solo paso, como en Kimai.
--
-- No se relaja la inalterabilidad: los marcajes manuales siguen siendo eventos
-- nuevos con source='correction', y quedan auditados. Lo que se añade aquí es
-- solo el ajuste por organización de QUIÉN puede hacerlo y con qué horario de
-- comida por defecto.
-- ============================================================

ALTER TABLE organizations
    -- Si está en false, solo la administración registra jornadas manualmente.
    -- Se deja activado por defecto para que el alta manual funcione desde el
    -- primer momento, pero conviene valorarlo: una plantilla que puede declarar
    -- sus propias horas a posteriori debilita el valor probatorio del registro.
    ADD COLUMN self_entry_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    -- Horario de comida por defecto que propone el formulario (hora local).
    ADD COLUMN lunch_start TIME NOT NULL DEFAULT '14:00',
    ADD COLUMN lunch_end   TIME NOT NULL DEFAULT '15:00';

-- Distingue las jornadas dadas de alta en bloque desde el formulario manual de
-- las subsanaciones puntuales de un único marcaje. Ambas son 'correction' en
-- `source`; esto permite agrupar los cuatro eventos de una misma jornada y
-- mostrarlos juntos en la auditoría.
ALTER TABLE clock_events
    ADD COLUMN entry_batch UUID;

CREATE INDEX idx_clock_events_batch ON clock_events(entry_batch)
    WHERE entry_batch IS NOT NULL;
