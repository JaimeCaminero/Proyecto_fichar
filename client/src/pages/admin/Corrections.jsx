import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, EmptyRow, Field, PageHead } from '../../components/Ui.jsx';
import { IconCheck, IconHistory } from '../../components/Icons.jsx';

const TYPE_LABEL = {
  in: 'Entrada',
  pause_start: 'Inicio descanso',
  pause_end: 'Fin descanso',
  out: 'Salida',
};

/** Valor para <input type="datetime-local">, que trabaja en hora local. */
function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export default function Corrections() {
  const scope = useOrgScope();

  const [employees, setEmployees] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [events, setEvents] = useState([]);
  const [type, setType] = useState('in');
  const [dateTime, setDateTime] = useState(() => toLocalInputValue(new Date()));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!scope.ready) return;
    api('GET', `/api/users${scope.qs}`)
      .then((r) => setEmployees(r.users.filter((u) => u.status !== 'disabled')))
      .catch((e) => setError(e.message));
  }, [scope.ready, scope.qs]);

  const loadEvents = useCallback(async () => {
    if (!selectedUser || !scope.ready) { setEvents([]); return; }
    try {
      const r = await api('GET', `/api/corrections/employee/${selectedUser}${scope.qs}`);
      setEvents(r.events);
    } catch (err) {
      setError(err.message);
    }
  }, [selectedUser, scope.ready, scope.qs]);

  useEffect(() => { loadEvents(); }, [loadEvents]);

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const payload = {
        userId: Number(selectedUser),
        type,
        eventTime: new Date(dateTime).toISOString(),
        reason: reason.trim(),
      };
      if (scope.isSuper) payload.orgId = Number(scope.orgId);
      await api('POST', '/api/corrections', payload);
      setNotice('Subsanación registrada. Queda constancia en la auditoría con tu identidad y el motivo.');
      setReason('');
      await loadEvents();
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  const selectedName = employees.find((u) => String(u.id) === String(selectedUser))?.fullName;

  return (
    <>
      <PageHead
        title="Subsanaciones"
        description="Para corregir un olvido o un error de marcaje. Los fichajes son inalterables por ley: subsanar no edita ni borra nada, añade un asiento nuevo marcado como «Subsanado»."
      />

      <OrgPicker scope={scope} />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Nueva subsanación</div>
              <p className="card__desc">
                El motivo es obligatorio y se conserva junto a tu nombre y la fecha del cambio: es lo
                que justifica la corrección ante una inspección.
              </p>
            </div>
          </div>
          <div className="card__body">
            <form onSubmit={onSubmit} noValidate>
              <div className="form-grid">
                <Field label="Empleado" required htmlFor="c-user">
                  <select
                    id="c-user"
                    required
                    value={selectedUser}
                    onChange={(e) => setSelectedUser(e.target.value)}
                  >
                    <option value="">— Selecciona —</option>
                    {employees.map((u) => (
                      <option key={u.id} value={u.id}>{u.fullName}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Tipo de marcaje" required htmlFor="c-type">
                  <select id="c-type" value={type} onChange={(e) => setType(e.target.value)}>
                    {Object.entries(TYPE_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Fecha y hora efectiva"
                  required
                  htmlFor="c-time"
                  hint="La hora en que debió registrarse. No se admiten fechas futuras."
                >
                  <input
                    id="c-time"
                    type="datetime-local"
                    required
                    value={dateTime}
                    max={toLocalInputValue(new Date())}
                    onChange={(e) => setDateTime(e.target.value)}
                  />
                </Field>
                <Field
                  label="Motivo"
                  required
                  htmlFor="c-reason"
                  hint="Mínimo 10 caracteres. Sé concreto: es la justificación que se conserva."
                  full
                >
                  <textarea
                    id="c-reason"
                    required
                    minLength={10}
                    rows={2}
                    placeholder="Ej.: El trabajador olvidó fichar la salida al final del turno."
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
              </div>
              <div className="row row--end" style={{ marginTop: '1.1rem' }}>
                <button className="btn" disabled={busy || !selectedUser}>
                  {busy && <span className="spinner" />}
                  <IconCheck size={16} />
                  Registrar subsanación
                </button>
              </div>
            </form>
          </div>
        </div>

        {selectedUser && (
          <div className="card card--flush">
            <div className="card__head">
              <div>
                <div className="card__title">Historial de {selectedName}</div>
                <p className="card__desc">
                  Marcajes más recientes primero. Los subsanados se distinguen de los fichados por la persona.
                </p>
              </div>
            </div>
            <div className="card__body">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Hora</th>
                      <th>Marcaje</th>
                      <th>Origen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.length === 0 && (
                      <EmptyRow colSpan={4} icon={IconHistory} title="Esta persona no tiene marcajes">
                        En cuanto fiche por primera vez aparecerán aquí.
                      </EmptyRow>
                    )}
                    {events.map((ev) => (
                      <tr key={ev.id}>
                        <td className="muted small">
                          {new Date(ev.eventTime).toLocaleDateString('es-ES', {
                            weekday: 'short', day: '2-digit', month: 'short',
                          })}
                        </td>
                        <td className="time">
                          {new Date(ev.eventTime).toLocaleTimeString('es-ES')}
                        </td>
                        <td>{TYPE_LABEL[ev.type]}</td>
                        <td>
                          <span className={`pill pill--${ev.source}`}>
                            {ev.source === 'correction' ? 'Subsanado' : 'Web'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
