import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client.js';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, EmptyRow, Field, PageHead } from '../../components/Ui.jsx';
import { IconShield } from '../../components/Icons.jsx';

const ACTION = {
  correction_add:        { label: 'Subsanación de fichaje', pill: 'correction' },
  journey_add:           { label: 'Jornada registrada a mano', pill: 'correction' },
  journey_self_add:      { label: 'Jornada declarada por la persona', pill: 'invited' },
  shift_auto_closed:     { label: 'Jornada cerrada por el sistema', pill: 'danger' },
  holiday_add:           { label: 'Festivo añadido', pill: 'neutral' },
  holiday_remove:        { label: 'Festivo eliminado', pill: 'neutral' },
  holidays_import:       { label: 'Festivos nacionales importados', pill: 'neutral' },
  absence_add:           { label: 'Ausencia registrada', pill: 'invited' },
  absence_remove:        { label: 'Ausencia eliminada', pill: 'neutral' },
  worker_rep_access:     { label: 'Consulta de la representación legal', pill: 'web' },
  user_create:           { label: 'Alta de usuario', pill: 'active' },
  user_update:           { label: 'Actualización de usuario', pill: 'neutral' },
  user_disable:          { label: 'Baja de usuario', pill: 'danger' },
  user_enable:           { label: 'Reactivación de usuario', pill: 'active' },
  user_delete:           { label: 'Cuenta suprimida', pill: 'danger' },
  user_activate:         { label: 'Activación de cuenta', pill: 'active' },
  invite_resend:         { label: 'Reenvío de invitación', pill: 'neutral' },
  password_reset:        { label: 'Contraseña restablecida', pill: 'invited' },
  password_reset_issued: { label: 'Enlace de restablecimiento enviado', pill: 'invited' },
  org_create:            { label: 'Alta de organización', pill: 'active' },
  org_update:            { label: 'Actualización de organización', pill: 'neutral' },
  org_suspend:           { label: 'Organización suspendida', pill: 'danger' },
  org_activate:          { label: 'Organización reactivada', pill: 'active' },
  report_generate:       { label: 'Generación de informe', pill: 'web' },
  part_time_summary:     { label: 'Resumen de tiempo parcial emitido', pill: 'web' },
  document_upload:       { label: 'Documentación archivada', pill: 'active' },
  document_download:     { label: 'Documentación descargada', pill: 'web' },
  document_archive:      { label: 'Vigencia de documento cerrada', pill: 'neutral' },
  document_delete:       { label: 'Documentación eliminada', pill: 'danger' },
};

const fmtDateTime = (iso) =>
  new Date(iso).toLocaleString('es-ES', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

/** Resumen legible del cambio, según el tipo de acción. */
function Detail({ log }) {
  // Alta manual de jornada: interesa el tramo declarado, no los ids de los eventos.
  if ((log.action === 'journey_add' || log.action === 'journey_self_add') && log.newValue) {
    const v = log.newValue;
    const hours = Math.round((v.workedMs / 3600000) * 100) / 100;
    return (
      <>
        {v.date} de <strong>{v.start}</strong> a <strong>{v.end}</strong>
        {v.endsNextDay && ' (+1)'}
        {v.breakStart && <> · pausa {v.breakStart}–{v.breakEnd}</>}
        <> · {hours} h efectivas</>
      </>
    );
  }

  if (log.action === 'correction_add' && log.newValue) {
    return (
      <>
        Nuevo marcaje: <strong>{log.newValue.type}</strong> a las{' '}
        {fmtDateTime(log.newValue.eventTime)}
        {log.oldValue && (
          <> · sustituye al asiento #{log.oldValue.id} ({fmtDateTime(log.oldValue.eventTime)})</>
        )}
      </>
    );
  }

  // Cambios de campos: se listan solo los que realmente variaron.
  if (log.oldValue && log.newValue) {
    const changed = Object.keys(log.newValue).filter(
      (k) => String(log.oldValue[k]) !== String(log.newValue[k])
    );
    if (changed.length === 0) return <>—</>;
    return (
      <>
        {changed.map((k) => (
          <div key={k}>
            {k}: <s>{String(log.oldValue[k] ?? '—')}</s> → <strong>{String(log.newValue[k] ?? '—')}</strong>
          </div>
        ))}
      </>
    );
  }

  if (log.action === 'report_generate' && log.newValue) {
    return <>Periodo {log.newValue.month} en {String(log.newValue.format).toUpperCase()}</>;
  }
  return <>—</>;
}

export default function AuditLog() {
  const scope = useOrgScope();
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!scope.ready) return;
    try {
      const r = await api('GET', `/api/corrections/audit${scope.qs}`);
      setLogs(r.logs);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [scope.ready, scope.qs]);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(
    () => (filter ? logs.filter((l) => l.action === filter) : logs),
    [logs, filter]
  );

  // Solo se ofrecen en el filtro las acciones que este registro contiene.
  const presentActions = useMemo(
    () => [...new Set(logs.map((l) => l.action))].sort(),
    [logs]
  );

  return (
    <>
      <PageHead
        title="Auditoría"
        description="Rastro de todas las acciones sensibles: quién las hizo, sobre quién, cuándo y por qué. Este registro también es inalterable a nivel de base de datos."
      />

      <OrgPicker scope={scope} />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Movimientos</div>
              <p className="card__desc">
                {logs.length >= 500
                  ? 'Se muestran los 500 más recientes.'
                  : `${logs.length} ${logs.length === 1 ? 'movimiento' : 'movimientos'} registrados.`}
              </p>
            </div>
            <div style={{ minWidth: 230 }}>
              <Field label="Filtrar por acción" htmlFor="a-filter">
                <select id="a-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="">Todas las acciones</option>
                  {presentActions.map((a) => (
                    <option key={a} value={a}>{ACTION[a]?.label ?? a}</option>
                  ))}
                </select>
              </Field>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Acción</th>
                    <th>Autor</th>
                    <th>Afecta a</th>
                    <th>Motivo</th>
                    <th>Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.length === 0 && (
                    <EmptyRow
                      colSpan={6}
                      icon={IconShield}
                      title={filter ? 'Ningún movimiento de ese tipo' : 'Sin movimientos todavía'}
                    >
                      {filter
                        ? 'Prueba a quitar el filtro para ver el resto del historial.'
                        : 'Aquí se irá anotando cada alta, baja, subsanación e informe generado.'}
                    </EmptyRow>
                  )}
                  {visible.map((l) => (
                    <tr key={l.id}>
                      <td className="time muted small" style={{ whiteSpace: 'nowrap' }}>
                        {fmtDateTime(l.createdAt)}
                      </td>
                      <td>
                        <span className={`pill pill--${ACTION[l.action]?.pill ?? 'neutral'}`}>
                          {ACTION[l.action]?.label ?? l.action}
                        </span>
                      </td>
                      <td>{l.actorName || '—'}</td>
                      <td>{l.targetName || '—'}</td>
                      <td className="small">{l.reason || '—'}</td>
                      <td className="muted small" style={{ maxWidth: 300 }}>
                        <Detail log={l} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
