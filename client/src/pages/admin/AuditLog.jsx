import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';

const ACTION_LABEL = {
  correction_add: 'Subsanación de fichaje',
  user_create: 'Alta de usuario',
  user_update: 'Actualización de usuario',
  user_disable: 'Baja de usuario',
  user_activate: 'Activación de cuenta',
  invite_resend: 'Reenvío de invitación',
  org_create: 'Alta de organización',
  report_generate: 'Generación de informe',
};

export default function AuditLog() {
  const { user } = useAuth();
  const isSuper = user?.role === 'superadmin';
  const [orgs, setOrgs] = useState([]);
  const [orgId, setOrgId] = useState('');
  const [logs, setLogs] = useState([]);
  const [error, setError] = useState('');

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
      const r = await api('GET', `/api/corrections/audit${qs}`);
      setLogs(r.logs);
    } catch (err) {
      setError(err.message);
    }
  }, [isSuper, orgId]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="card">
      <h2>Registro de auditoría</h2>
      <p className="muted">
        Trazabilidad completa de las acciones sensibles. Este registro también es inalterable.
      </p>
      {isSuper && (
        <div className="form-group" style={{ maxWidth: 400 }}>
          <label>Organización</label>
          <select value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
      )}
      {error && <div className="alert error">{error}</div>}
      <table className="data">
        <thead>
          <tr>
            <th>Fecha</th><th>Acción</th><th>Realizada por</th>
            <th>Sobre</th><th>Motivo</th><th>Detalle</th>
          </tr>
        </thead>
        <tbody>
          {logs.length === 0 && (
            <tr><td colSpan="6" className="muted">Sin movimientos</td></tr>
          )}
          {logs.map((l) => (
            <tr key={l.id}>
              <td className="mono">{new Date(l.createdAt).toLocaleString('es-ES')}</td>
              <td>{ACTION_LABEL[l.action] || l.action}</td>
              <td>{l.actorName || '—'}</td>
              <td>{l.targetName || '—'}</td>
              <td>{l.reason || '—'}</td>
              <td className="muted" style={{ maxWidth: 260 }}>
                {l.action === 'correction_add' && l.newValue && (
                  <small>
                    Nuevo: {l.newValue.type} a las{' '}
                    {new Date(l.newValue.eventTime).toLocaleString('es-ES')}
                    {l.oldValue && (
                      <> · Sustituye al evento #{l.oldValue.id} ({l.oldValue.type},{' '}
                      {new Date(l.oldValue.eventTime).toLocaleString('es-ES')})</>
                    )}
                  </small>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
