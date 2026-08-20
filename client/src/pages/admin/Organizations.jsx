import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { Alert, EmptyRow, Field, Modal, PageHead } from '../../components/Ui.jsx';
import {
  IconBan,
  IconBuilding,
  IconCheck,
  IconEdit,
  IconMail,
  IconPlay,
} from '../../components/Icons.jsx';

const emptyForm = {
  name: '', legalName: '', cif: '', ccc: '', adminEmail: '', adminName: '', adminNif: '',
};

export default function Organizations() {
  const [orgs, setOrgs] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [suspending, setSuspending] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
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

  async function run(fn, successMsg) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await fn();
      if (successMsg) {
        setNotice(
          result?.emailSent === false && result?.emailMode !== 'dev-log'
            ? `${successMsg} Aviso: el correo NO ha salido (revisa la configuración SMTP).`
            : successMsg
        );
      }
      await load();
      return result;
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function onCreate(e) {
    e.preventDefault();
    const r = await run(
      () => api('POST', '/api/orgs', form),
      'Organización creada. Se ha enviado la invitación a su administrador.'
    );
    if (r) setForm(emptyForm);
  }

  async function onSaveEdit(e) {
    e.preventDefault();
    const { id, name, legalName, cif, ccc } = editing;
    const r = await run(
      () => api('PUT', `/api/orgs/${id}`, { name, legalName, cif, ccc }),
      'Datos de la organización actualizados.'
    );
    if (r) setEditing(null);
  }

  async function onSuspend(e) {
    e.preventDefault();
    const r = await run(
      () => api('POST', `/api/orgs/${suspending.id}/suspend`, { reason: suspendReason }),
      'Acceso suspendido. Los registros de jornada se conservan intactos.'
    );
    if (r) {
      setSuspending(null);
      setSuspendReason('');
    }
  }

  const onActivate = (o) =>
    run(
      () => api('POST', `/api/orgs/${o.id}/activate`),
      `${o.name} vuelve a tener acceso.`
    );

  return (
    <>
      <PageHead
        title="Organizaciones"
        description="Cada organización es una empresa con su propia plantilla y sus propios registros, aislados del resto. Al crearla se invita a su administrador, que a partir de ahí gestiona a su equipo."
      />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Alta de organización</div>
              <p className="card__desc">
                La razón social, el CIF y el CCC se imprimen en todos los informes para la Inspección.
              </p>
            </div>
          </div>
          <div className="card__body">
            <form onSubmit={onCreate} noValidate>
              <div className="form-grid">
                <Field label="Nombre comercial" required htmlFor="o-name">
                  <input id="o-name" required value={form.name} onChange={set('name')} />
                </Field>
                <Field label="Razón social" required htmlFor="o-legal">
                  <input id="o-legal" required value={form.legalName} onChange={set('legalName')} />
                </Field>
                <Field
                  label="CIF"
                  required
                  htmlFor="o-cif"
                  hint="Se comprueba el dígito de control, así que un CIF mal teclado no entra."
                >
                  <input id="o-cif" required placeholder="B12345674" value={form.cif} onChange={set('cif')} />
                </Field>
                <Field label="Código de Cuenta de Cotización" htmlFor="o-ccc">
                  <input id="o-ccc" value={form.ccc} onChange={set('ccc')} />
                </Field>
              </div>

              <h3 style={{ margin: '1.5rem 0 0.75rem' }}>Administrador de la organización</h3>
              <div className="form-grid">
                <Field label="Nombre y apellidos" required htmlFor="o-admin">
                  <input id="o-admin" required value={form.adminName} onChange={set('adminName')} />
                </Field>
                <Field label="Correo electrónico" required htmlFor="o-email" hint="Ahí recibirá la invitación.">
                  <input id="o-email" type="email" required value={form.adminEmail} onChange={set('adminEmail')} />
                </Field>
                <Field label="NIF / NIE" htmlFor="o-anif">
                  <input id="o-anif" value={form.adminNif} onChange={set('adminNif')} />
                </Field>
              </div>

              <div className="row row--end" style={{ marginTop: '1.1rem' }}>
                <button className="btn" disabled={busy}>
                  {busy && <span className="spinner" />}
                  <IconMail size={16} />
                  Crear e invitar al administrador
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Organizaciones registradas</div>
              <p className="card__desc">{orgs.length} en total.</p>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Organización</th>
                    <th>CIF</th>
                    <th>CCC</th>
                    <th className="num">Personas</th>
                    <th>Estado</th>
                    <th>Alta</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {orgs.length === 0 && (
                    <EmptyRow colSpan={7} icon={IconBuilding} title="Sin organizaciones">
                      Crea la primera con el formulario de arriba.
                    </EmptyRow>
                  )}
                  {orgs.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <div className="strong">{o.name}</div>
                        <div className="muted small">{o.legalName}</div>
                      </td>
                      <td className="time">{o.cif}</td>
                      <td className="time muted">{o.ccc || '—'}</td>
                      <td className="num">{o.userCount}</td>
                      <td>
                        {o.status === 'suspended' ? (
                          <>
                            <span className="pill pill--danger">Suspendida</span>
                            <div className="muted small" style={{ marginTop: '0.3rem', maxWidth: 220 }}>
                              {o.suspendedReason}
                            </div>
                          </>
                        ) : (
                          <span className="pill pill--active">
                            <span className="pill__dot" />
                            Activa
                          </span>
                        )}
                      </td>
                      <td className="muted small">
                        {new Date(o.createdAt).toLocaleDateString('es-ES', {
                          day: '2-digit', month: 'short', year: 'numeric',
                        })}
                      </td>
                      <td>
                        <div className="cell-actions">
                          <button className="btn btn--secondary btn--sm" onClick={() => setEditing({ ...o })}>
                            <IconEdit size={14} />
                            Editar
                          </button>
                          {o.status === 'suspended' ? (
                            <button
                              className="btn btn--sm"
                              disabled={busy}
                              onClick={() => onActivate(o)}
                            >
                              <IconPlay size={13} />
                              Reactivar
                            </button>
                          ) : (
                            <button
                              className="btn btn--danger btn--sm"
                              disabled={busy}
                              onClick={() => { setSuspendReason(''); setSuspending(o); }}
                            >
                              <IconBan size={14} />
                              Suspender
                            </button>
                          )}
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

      {suspending && (
        <Modal title={`Suspender ${suspending.name}`} onClose={() => setSuspending(null)}>
          <form onSubmit={onSuspend} noValidate>
            <div className="card__body">
              <Alert kind="warning" title="Se corta el acceso, no se borra nada">
                Nadie de esta organización podrá entrar —tampoco su administración— y las
                sesiones abiertas se cierran al instante. Los {suspending.userCount} registros
                de plantilla y todo su historial de fichajes se conservan íntegros: la empresa
                sigue obligada a guardarlos cuatro años y tú puedes seguir emitiendo sus
                informes. Es reversible en cualquier momento.
              </Alert>
              <div className="form-grid" style={{ marginTop: '1rem' }}>
                <Field
                  label="Motivo"
                  required
                  htmlFor="s-reason"
                  full
                  hint="Queda en la auditoría y se muestra en el listado."
                >
                  <input
                    id="s-reason"
                    required
                    minLength={10}
                    placeholder="Ej.: Fin de contrato de servicio el 31/08"
                    value={suspendReason}
                    onChange={(e) => setSuspendReason(e.target.value)}
                  />
                </Field>
              </div>
            </div>
            <div className="card__foot row row--end">
              <button type="button" className="btn btn--secondary" onClick={() => setSuspending(null)}>
                Cancelar
              </button>
              <button className="btn btn--danger" disabled={busy || suspendReason.trim().length < 10}>
                {busy && <span className="spinner" />}
                <IconBan size={16} />
                Suspender el acceso
              </button>
            </div>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title={`Editar ${editing.name}`} onClose={() => setEditing(null)}>
          <form onSubmit={onSaveEdit} noValidate>
            <div className="card__body">
              <p className="muted small" style={{ marginBottom: '1rem' }}>
                Estos datos encabezan cada informe entregado a la Inspección. El cambio queda
                registrado en la auditoría con los valores anterior y nuevo.
              </p>
              <div className="form-grid">
                <Field label="Nombre comercial" required htmlFor="eo-name" full>
                  <input
                    id="eo-name"
                    required
                    value={editing.name}
                    onChange={(e) => setEditing((s) => ({ ...s, name: e.target.value }))}
                  />
                </Field>
                <Field label="Razón social" required htmlFor="eo-legal" full>
                  <input
                    id="eo-legal"
                    required
                    value={editing.legalName}
                    onChange={(e) => setEditing((s) => ({ ...s, legalName: e.target.value }))}
                  />
                </Field>
                <Field label="CIF" required htmlFor="eo-cif">
                  <input
                    id="eo-cif"
                    required
                    value={editing.cif}
                    onChange={(e) => setEditing((s) => ({ ...s, cif: e.target.value }))}
                  />
                </Field>
                <Field label="Código de Cuenta de Cotización" htmlFor="eo-ccc">
                  <input
                    id="eo-ccc"
                    value={editing.ccc || ''}
                    onChange={(e) => setEditing((s) => ({ ...s, ccc: e.target.value }))}
                  />
                </Field>
              </div>
            </div>
            <div className="card__foot row row--end">
              <button type="button" className="btn btn--secondary" onClick={() => setEditing(null)}>
                Cancelar
              </button>
              <button className="btn" disabled={busy}>
                {busy && <span className="spinner" />}
                <IconCheck size={16} />
                Guardar cambios
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
