import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';

const emptyForm = {
  name: '', legalName: '', cif: '', ccc: '', adminEmail: '', adminName: '', adminNif: '',
};

export default function Organizations() {
  const [orgs, setOrgs] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api('GET', '/api/orgs');
      setOrgs(r.organizations);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      await api('POST', '/api/orgs', form);
      setNotice('Organización creada. Se ha enviado la invitación al administrador.');
      setForm(emptyForm);
      await load();
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Alta de organización</h2>
        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert success">{notice}</div>}
        <form onSubmit={onSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label>Nombre comercial *</label>
              <input required value={form.name} onChange={set('name')} />
            </div>
            <div className="form-group">
              <label>Razón social *</label>
              <input required value={form.legalName} onChange={set('legalName')} />
            </div>
            <div className="form-group">
              <label>CIF *</label>
              <input required placeholder="B12345678" value={form.cif} onChange={set('cif')} />
            </div>
            <div className="form-group">
              <label>Código Cuenta de Cotización</label>
              <input value={form.ccc} onChange={set('ccc')} />
            </div>
          </div>
          <h2 style={{ marginTop: '1rem' }}>Administrador de la organización</h2>
          <div className="grid-2">
            <div className="form-group">
              <label>Nombre completo *</label>
              <input required value={form.adminName} onChange={set('adminName')} />
            </div>
            <div className="form-group">
              <label>Email * (recibirá la invitación)</label>
              <input required type="email" value={form.adminEmail} onChange={set('adminEmail')} />
            </div>
            <div className="form-group">
              <label>NIF/NIE</label>
              <input value={form.adminNif} onChange={set('adminNif')} />
            </div>
          </div>
          <button className="btn" disabled={busy}>{busy ? 'Creando…' : 'Crear organización'}</button>
        </form>
      </div>

      <div className="card">
        <h2>Organizaciones registradas</h2>
        <table className="data">
          <thead>
            <tr><th>Nombre</th><th>Razón social</th><th>CIF</th><th>Usuarios</th><th>Alta</th></tr>
          </thead>
          <tbody>
            {orgs.map((o) => (
              <tr key={o.id}>
                <td>{o.name}</td>
                <td>{o.legalName}</td>
                <td className="mono">{o.cif}</td>
                <td>{o.userCount}</td>
                <td>{new Date(o.createdAt).toLocaleDateString('es-ES')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
