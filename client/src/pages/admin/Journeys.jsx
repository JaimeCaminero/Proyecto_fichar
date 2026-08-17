import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import JourneyForm from '../../components/JourneyForm.jsx';
import { Alert, EmptyRow, Field, PageHead } from '../../components/Ui.jsx';
import { IconClock, IconEdit, IconPlay } from '../../components/Icons.jsx';

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const fmtDay = (dayKey) =>
  new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(`${dayKey}T12:00:00`)
  );

/**
 * Registro manual de jornadas de la plantilla, con el detalle de un empleado y un
 * mes para ver qué falta.
 *
 * Es la pantalla que resuelve el caso real más frecuente: alguien olvidó fichar y
 * hay que dejar constancia de la jornada. No modifica nada: añade los marcajes que
 * faltan como declarados y con motivo, igual que una subsanación.
 */
export default function Journeys() {
  const { user } = useAuth();
  const scope = useOrgScope();

  const [employees, setEmployees] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [month, setMonth] = useState(currentMonth);
  const [days, setDays] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!scope.ready) return;
    api('GET', `/api/users${scope.qs}`)
      .then((r) => setEmployees(r.users.filter((u) => u.status === 'active')))
      .catch((e) => setError(e.message));
  }, [scope.ready, scope.qs]);

  const loadDetail = useCallback(async () => {
    if (!selectedUser || !scope.ready) { setDays(null); return; }
    try {
      // El panel ya calcula las incidencias de cada persona para el mes pedido,
      // así que no hace falta una consulta específica por empleado.
      const sep = scope.qs ? '&' : '?';
      const r = await api('GET', `/api/reports/overview${scope.qs}${sep}month=${month}`);
      const person = r.staff.find((p) => String(p.id) === String(selectedUser));
      setDays(person ? { incidentDays: person.incidentDays, month: person.month } : null);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [selectedUser, month, scope.ready, scope.qs]);

  useEffect(() => { loadDetail(); }, [loadDetail]);

  async function submitJourney(payload) {
    setFormError('');
    setBusy(true);
    try {
      const body = { ...payload };
      if (scope.isSuper) body.orgId = Number(scope.orgId);
      const r = await api('POST', '/api/corrections/journey', body);
      setFormOpen(false);
      const name = employees.find((u) => u.id === body.userId)?.fullName ?? 'el empleado';
      setNotice(
        `Jornada registrada para ${name}: ${Math.round((r.workedMs / 3600000) * 100) / 100} h efectivas` +
          (r.endsNextDay ? ' (turno de noche, salida al día siguiente).' : '.')
      );
      await loadDetail();
    } catch (err) {
      setFormError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  const selectedName = employees.find((u) => String(u.id) === String(selectedUser))?.fullName;

  return (
    <>
      <PageHead
        title="Registro manual de jornadas"
        description="Da de alta una jornada completa —entrada, pausa de comida y salida— cuando alguien ha olvidado fichar. Se guarda como marcaje declarado, con motivo y trazabilidad, sin tocar nada de lo ya registrado."
      >
        <button
          className="btn"
          onClick={() => { setFormError(''); setFormOpen(true); }}
          disabled={employees.length === 0}
        >
          <IconPlay size={16} />
          Nuevo registro
        </button>
      </PageHead>

      <OrgPicker scope={scope} />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        {employees.length === 0 && !scope.noOrgs && (
          <Alert kind="info" title="No hay empleados activos">
            Solo se pueden registrar jornadas de cuentas ya activadas. Da de alta a tu equipo y espera
            a que definan su contraseña.
          </Alert>
        )}

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Cómo se registra una jornada</div>
              <p className="card__desc">
                Un alta manual no es un fichaje en tiempo real y la aplicación no finge que lo sea.
              </p>
            </div>
          </div>
          <div className="card__body">
            <ul className="bullets">
              <li>
                Se generan los marcajes que corresponden: entrada, inicio y fin de la pausa, y salida.
              </li>
              <li>
                Todos quedan marcados como <span className="pill pill--correction">Subsanado</span>, de
                forma que se distinguen de lo fichado por la persona.
              </li>
              <li>El motivo es obligatorio y se conserva junto a tu nombre y la fecha del alta.</li>
              <li>
                Si la salida es anterior a la entrada se entiende turno de noche: la jornada completa
                cuenta en el día de entrada.
              </li>
              <li>
                No se admite si ya hay marcajes en ese intervalo. En ese caso usa las{' '}
                <strong>subsanaciones</strong> puntuales, marcaje a marcaje.
              </li>
            </ul>
          </div>
        </div>

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Comprobar un empleado</div>
              <p className="card__desc">Qué jornadas tiene sin cerrar o pendientes de revisar.</p>
            </div>
            <div className="row" style={{ gap: '0.75rem' }}>
              <div style={{ minWidth: 190 }}>
                <Field label="Empleado" htmlFor="j-emp">
                  <select id="j-emp" value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
                    <option value="">— Selecciona —</option>
                    {employees.map((u) => (
                      <option key={u.id} value={u.id}>{u.fullName}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div style={{ minWidth: 140 }}>
                <Field label="Mes" htmlFor="j-month">
                  <input
                    id="j-month"
                    type="month"
                    value={month}
                    max={currentMonth()}
                    onChange={(e) => setMonth(e.target.value)}
                  />
                </Field>
              </div>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Jornada</th>
                    <th>Situación</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {!selectedUser && (
                    <EmptyRow colSpan={3} icon={IconClock} title="Elige un empleado">
                      Verás sus jornadas incompletas del mes para decidir si hay que registrarlas.
                    </EmptyRow>
                  )}
                  {selectedUser && days?.incidentDays?.length === 0 && (
                    <EmptyRow colSpan={3} icon={IconClock} title={`${selectedName} está al día`}>
                      No tiene jornadas sin cerrar este mes. Acumula {days.month}.
                    </EmptyRow>
                  )}
                  {selectedUser && days?.incidentDays?.map((d) => (
                    <tr key={d} className="is-flagged">
                      <td>{fmtDay(d)}</td>
                      <td>
                        <span className="pill pill--invited">
                          <span className="pill__dot" />
                          Sin cerrar o con marcaje anómalo
                        </span>
                      </td>
                      <td>
                        <div className="cell-actions">
                          <button
                            className="btn btn--secondary btn--sm"
                            onClick={() => { setFormError(''); setFormOpen(true); }}
                          >
                            <IconEdit size={14} />
                            Registrar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {formOpen && (
        <JourneyForm
          title="Nuevo registro de jornada"
          employees={employees}
          defaultUserId={selectedUser}
          lunch={{
            start: user?.org?.lunchStart ?? '14:00',
            end: user?.org?.lunchEnd ?? '15:00',
          }}
          busy={busy}
          error={formError}
          onSubmit={submitJourney}
          onClose={() => setFormOpen(false)}
        />
      )}
    </>
  );
}
