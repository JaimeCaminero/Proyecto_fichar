import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

const TYPE_LABEL = {
  in: 'Entrada',
  pause_start: 'Inicio descanso',
  pause_end: 'Fin descanso',
  out: 'Salida',
};

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function Corrections() {
  const { user } = useAuth();
  const isSuper = user?.role === 'superadmin';

  const [orgs, setOrgs] = useState([]);
  const [orgId, setOrgId] = useState('');
  const [employees, setEmployees] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [events, setEvents] = useState([]);
  const [type, setType] = useState('in');
  const [dateTime, setDateTime] = useState(toLocalInputValue(new Date()));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isSuper) {
      api('GET', '/api/orgs').then((r) => {
        setOrgs(r.organizations);
        if (r.organizations[0]) setOrgId(String(r.organizations[0].id));
      }).catch((e) => setError(e.message));
    }
  }, [isSuper]);

  useEffect(() => {
    const qs = isSuper && orgId ? `?orgId=${orgId}` : '';
    api('GET', `/api/users${qs}`)
      .then((r) => setEmployees(r.users.filter((u) => u.status !== 'disabled')))
      .catch((e) => setError(e.message));
  }, [isSuper, orgId]);

  const loadEvents = useCallback(async () => {
    if (!selectedUser) { setEvents([]); return; }
    try {
      const qs = isSuper && orgId ? `?orgId=${orgId}` : '';
      const r = await api('GET', `/api/corrections/employee/${selectedUser}${qs}`);
      setEvents(r.events);
    } catch (err) {
      setError(err.message);
    }
  }, [selectedUser, isSuper, orgId]);

  useEffect(() => { loadEvents(); }, [loadEvents]);

  async function onSubmit(e) {
    e.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      const payload = {
        userId: Number(selectedUser),
        type,
        eventTime: new Date(dateTime).toISOString(),
        reason: reason.trim(),
      };
      if (isSuper) payload.orgId = Number(orgId);
      await api('POST', '/api/corrections', payload);
      setNotice('Registro subsanado. Queda constancia en la auditoría con el motivo indicado.');
      setReason('');
      await loadEvents();
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Subsanar registro (olvido o error de fichaje)</h2>
        <p className="muted">
          Los fichajes son inalterables: la subsanación crea un nuevo registro marcado como
          «Subsanado» y queda auditada con tu identidad y el motivo. Nunca se borra ni edita el historial.
        </p>
        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert success">{notice}</div>}
        <form onSubmit={onSubmit}>
          <div className="grid-2">
            {isSuper && (
              <div className="form-group">
                <label>Organización</label>
                <select value={orgId} onChange={(e) => setOrgId(e.target.value)}>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
            )}
            <div className="form-group">
              <label>Empleado *</label>
              <select required value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
                <option value="">— Selecciona —</option>
                {employees.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Tipo de marcaje *</label>
              <select value={type} onChange={(e) => setType(e.target.value)}>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Fecha y hora efectiva *</label>
              <input
                type="datetime-local"
                required
                value={dateTime}
                max={toLocalInputValue(new Date())}
                onChange={(e) => setDateTime(e.target.value)}
              />
            </div>
          </div>
          <div className="form-group">
            <label>Motivo de la subsanación * (obligatorio, mínimo 10 caracteres)</label>
            <textarea
              required
              minLength={10}
              rows={2}
              placeholder="Ej.: Olvido del trabajador al entrar"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <button className="btn" disabled={busy || !selectedUser}>
            {busy ? 'Guardando…' : 'Registrar subsanación'}
          </button>
        </form>
      </div>

      {selectedUser && (
        <div className="card">
          <h2>Historial del empleado</h2>
          <table className="data">
            <thead>
              <tr><th>Fecha</th><th>Hora</th><th>Evento</th><th>Origen</th></tr>
            </thead>
            <tbody>
              {events.length === 0 && (
                <tr><td colSpan="4" className="muted">Sin registros</td></tr>
              )}
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td>{new Date(ev.eventTime).toLocaleDateString('es-ES')}</td>
                  <td className="mono">{new Date(ev.eventTime).toLocaleTimeString('es-ES')}</td>
                  <td>{TYPE_LABEL[ev.type]}</td>
                  <td>
                    <span className={`badge ${ev.source}`}>
                      {ev.source === 'correction' ? 'Subsanado' : 'Web'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
