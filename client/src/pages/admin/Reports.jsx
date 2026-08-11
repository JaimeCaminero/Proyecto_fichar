import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function Reports() {
  const { user } = useAuth();
  const isSuper = user?.role === 'superadmin';

  const [orgs, setOrgs] = useState([]);
  const [orgId, setOrgId] = useState('');
  const [employees, setEmployees] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [month, setMonth] = useState(currentMonth());
  const [error, setError] = useState('');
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

  async function download(format) {
    setError('');
    setBusy(true);
    try {
      if (!selectedUser) throw new ApiError('Selecciona un empleado', 400);
      const params = new URLSearchParams({ userId: selectedUser, month, format });
      if (isSuper && orgId) params.set('orgId', orgId);

      // Descarga directa (GET no requiere CSRF); la cookie de sesión va incluida
      const res = await fetch(`/api/reports/employee?${params}`, { credentials: 'same-origin' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new ApiError(data.error || `Error ${res.status}`, res.status);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `registro_jornada_${month}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h2>Informe para Inspección de Trabajo</h2>
      <p className="muted">
        Documento con datos de la empresa, del trabajador y el detalle diario de la jornada
        (entradas, salidas, descansos y total de horas efectivas). Listo para entregar a la Inspección.
      </p>
      {error && <div className="alert error">{error}</div>}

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
        <label>Mes *</label>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </div>
      <div className="actions-row">
        <button className="btn" disabled={busy || !selectedUser} onClick={() => download('pdf')}>
          Descargar PDF
        </button>
        <button className="btn secondary" disabled={busy || !selectedUser} onClick={() => download('csv')}>
          Descargar CSV
        </button>
      </div>
    </div>
  );
}
