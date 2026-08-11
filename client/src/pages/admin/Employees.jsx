import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

const emptyForm = {
  email: '', fullName: '', nifNie: '', contractType: 'Tiempo completo', weeklyHours: 40,
};

const STATUS_LABEL = { invited: 'Invitado', active: 'Activo', disabled: 'Deshabilitado' };

export default function Employees() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [orgs, setOrgs] = useState([]);
  const [orgId, setOrgId] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const isSuper = user?.role === 'superadmin';

  useEffect(() => {
    if (isSuper) {
      api('GET', '/api/orgs').then((r) => {
        setOrgs(r.organizations);
        if (r.organizations[0]) setOrgId(String(r.organizations[0].id));
      }).catch((e) => setError(e.message));
    }
  }, [isSuper]);

  const load = useCallback(async () => {
    try {
      const qs = isSuper && orgId ? `?orgId=${orgId}` : '';
      const r = await api('GET', `/api/users${qs}`);
      setUsers(r.users);
    } catch (err) {
      setError(err.message);
    }
  }, [isSuper, orgId]);

  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      const payload = { ...form, weeklyHours: Number(form.weeklyHours) };
      if (isSuper) payload.orgId = Number(orgId);
      await api('POST', '/api/users', payload);
      setNotice('Empleado creado. Se ha enviado el email de invitación para que defina su contraseña.');
      setForm(emptyForm);
      await load();
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  async function resendInvite(u) {
    setError(''); setNotice('');
    try {
      await api('POST', `/api/users/${u.id}/resend-invite`);
      setNotice(`Invitación reenviada a ${u.email}`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function disable(u) {
    if (!window.confirm(`¿Deshabilitar a ${u.fullName}? No podrá iniciar sesión. Sus registros se conservan.`)) return;
    setError(''); setNotice('');
    try {
      await api('POST', `/api/users/${u.id}/disable`);
      setNotice('Usuario deshabilitado');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      {isSuper && (
        <div className="card">
          <div className="form-group" style={{ maxWidth: 400, marginBottom: 0 }}>
            <label>Organización</label>
            <select value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Alta de empleado</h2>
        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert success">{notice}</div>}
        <form onSubmit={onSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label>Nombre completo *</label>
              <input required value={form.fullName} onChange={set('fullName')} />
            </div>
            <div className="form-group">
              <label>Email * (recibirá la invitación)</label>
              <input required type="email" value={form.email} onChange={set('email')} />
            </div>
            <div className="form-group">
              <label>NIF/NIE *</label>
              <input required placeholder="12345678Z" value={form.nifNie} onChange={set('nifNie')} />
            </div>
            <div className="form-group">
              <label>Tipo de contrato / jornada</label>
              <select value={form.contractType} onChange={set('contractType')}>
                <option>Tiempo completo</option>
                <option>Tiempo parcial</option>
                <option>Indefinido</option>
                <option>Temporal</option>
                <option>Prácticas</option>
              </select>
            </div>
            <div className="form-group">
              <label>Jornada teórica semanal (horas)</label>
              <input type="number" min="1" max="60" step="0.5" value={form.weeklyHours} onChange={set('weeklyHours')} />
            </div>
          </div>
          <button className="btn" disabled={busy}>{busy ? 'Creando…' : 'Crear y enviar invitación'}</button>
        </form>
      </div>

      <div className="card">
        <h2>Empleados</h2>
        <table className="data">
          <thead>
            <tr><th>Nombre</th><th>Email</th><th>NIF/NIE</th><th>Contrato</th><th>Estado</th><th></th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.fullName}{u.role === 'admin' ? ' (admin)' : ''}</td>
                <td>{u.email}</td>
                <td className="mono">{u.nifNie}</td>
                <td>{u.contractType} · {u.weeklyHours}h</td>
                <td><span className={`badge ${u.status}`}>{STATUS_LABEL[u.status]}</span></td>
                <td className="actions-row">
                  {u.status === 'invited' && (
                    <button className="btn secondary" onClick={() => resendInvite(u)}>Reenviar invitación</button>
                  )}
                  {u.status !== 'disabled' && u.id !== user.id && (
                    <button className="btn danger" onClick={() => disable(u)}>Deshabilitar</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
