import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client.js';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, EmptyRow, PageHead } from '../../components/Ui.jsx';
import { IconAlert, IconRefresh, IconUsers } from '../../components/Icons.jsx';
import { formatTimeES, madridDayKey } from '../../utils/time.js';

const STATE = {
  working: { label: 'Trabajando', cls: 'active' },
  paused: { label: 'En descanso', cls: 'invited' },
  out: { label: 'Fuera', cls: 'disabled' },
};

/**
 * Panel de control de la organización, exclusivo de la administración.
 *
 * Responde a lo primero que se pregunta quien gestiona una plantilla: quién está
 * dentro ahora mismo, cuánto lleva cada persona este mes y qué jornadas están sin
 * cerrar. Antes había que entrar empleado por empleado para saberlo.
 */
export default function Overview() {
  const scope = useOrgScope();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    try {
      const r = await api('GET', `/api/reports/overview${scope.qs}`);
      setData(r);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scope.qs]);

  useEffect(() => { load(); }, [load]);

  // El estado en vivo caduca enseguida: se refresca solo cada minuto.
  useEffect(() => {
    const iv = setInterval(() => { load(); }, 60000);
    return () => clearInterval(iv);
  }, [load]);

  const staff = data?.staff ?? [];
  const totals = data?.totals;
  const withIncidents = staff.filter((p) => p.incidentDays.length > 0);
  const maxMonthMs = Math.max(1, ...staff.map((p) => p.monthMs));
  const todayKey = madridDayKey(new Date());

  return (
    <>
      <PageHead
        title="Panel de control"
        description="Estado de tu plantilla ahora mismo y horas acumuladas del mes en curso."
      >
        <button className="btn btn--secondary btn--sm" onClick={load} disabled={loading}>
          {loading ? <span className="spinner" /> : <IconRefresh size={15} />}
          Actualizar
        </button>
      </PageHead>

      <OrgPicker scope={scope} />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}

        {scope.noOrgs && (
          <Alert kind="info" title="Todavía no hay organizaciones">
            Da de alta una organización para ver su panel.
          </Alert>
        )}

        {totals && (
          <div className="stats">
            <div className="stat">
              <span className="stat__label">Fichando ahora</span>
              <span className="stat__value">{totals.workingNow}</span>
              <span className="stat__meta">de {totals.people} personas activas</span>
            </div>
            <div className="stat">
              <span className="stat__label">Horas del mes</span>
              <span className="stat__value">{totals.worked}</span>
              <span className="stat__meta">{totals.workedDecimal} h en toda la organización</span>
            </div>
            <div className="stat">
              <span className="stat__label">Plantilla</span>
              <span className="stat__value">{totals.people}</span>
              <span className="stat__meta">
                <Link to="/admin/employees">Gestionar empleados</Link>
              </span>
            </div>
            <div className="stat">
              <span className="stat__label">Jornadas sin cerrar</span>
              <span className="stat__value">{totals.openJourneys}</span>
              <span className={`stat__meta stat__meta--${totals.openJourneys > 0 ? 'warn' : 'ok'}`}>
                {totals.openJourneys > 0 ? 'Requieren subsanación' : 'Nada pendiente'}
              </span>
            </div>
          </div>
        )}

        {withIncidents.length > 0 && (
          <Alert kind="warning" title="Hay jornadas que necesitan revisión">
            {withIncidents.map((p) => `${p.fullName} (${p.incidentDays.length})`).join(' · ')}.{' '}
            <Link to="/admin/journeys">Regístralas o subsánalas</Link> para que el registro quede
            completo antes de generar informes.
          </Alert>
        )}

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Estado de la plantilla</div>
              <p className="card__desc">
                Se actualiza automáticamente cada minuto. «Hoy» es el día civil español.
              </p>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Persona</th>
                    <th>Estado</th>
                    <th>Desde</th>
                    <th>Hoy</th>
                    <th style={{ width: '26%' }}>Mes</th>
                    <th>Incidencias</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.length === 0 && !loading && (
                    <EmptyRow colSpan={6} icon={IconUsers} title="Sin personas activas">
                      Da de alta a tu equipo en la pantalla de Empleados.
                    </EmptyRow>
                  )}
                  {staff.map((p) => (
                    <tr key={p.id} className={p.incidentDays.length > 0 ? 'is-flagged' : undefined}>
                      <td>
                        <div className="strong">{p.fullName}</div>
                        <div className="muted small">{p.email}</div>
                      </td>
                      <td>
                        <span className={`pill pill--${STATE[p.state].cls}`}>
                          <span className="pill__dot" />
                          {STATE[p.state].label}
                        </span>
                      </td>
                      <td className="time muted small">
                        {p.since ? formatTimeES(p.since) : '—'}
                        {p.since && madridDayKey(new Date(p.since)) !== todayKey && (
                          <div className="muted small">día anterior</div>
                        )}
                      </td>
                      <td className="time">{p.todayMs > 0 ? p.today : '—'}</td>
                      <td>
                        <div className="row" style={{ gap: '0.6rem', flexWrap: 'nowrap' }}>
                          <span className="time" style={{ minWidth: '4.5rem' }}>{p.month}</span>
                          <span className="meter grow" title={`${p.month} este mes`}>
                            <span
                              className="meter__fill"
                              style={{ width: `${(p.monthMs / maxMonthMs) * 100}%` }}
                            />
                          </span>
                        </div>
                      </td>
                      <td>
                        {p.incidentDays.length === 0 ? (
                          <span className="muted small">—</span>
                        ) : (
                          <span className="pill pill--invited" title={p.incidentDays.join(', ')}>
                            <IconAlert size={12} />
                            {p.incidentDays.length}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {totals && (
            <div className="card__foot muted small">
              Total del mes: <strong>{totals.worked}</strong> ({totals.workedDecimal} h) · Actualizado
              a las {formatTimeES(data.generatedAt)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
