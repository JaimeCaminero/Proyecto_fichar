import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, EmptyRow, Field, Modal, PageHead } from '../../components/Ui.jsx';
import {
  IconAlert,
  IconCheck,
  IconEdit,
  IconKey,
  IconMail,
  IconRefresh,
  IconUsers,
  IconX,
} from '../../components/Icons.jsx';

const CONTRACTS = ['Tiempo completo', 'Tiempo parcial', 'Indefinido', 'Temporal', 'Prácticas'];
const STATUS = {
  invited: { label: 'Invitado', cls: 'invited' },
  active: { label: 'Activo', cls: 'active' },
  disabled: { label: 'Deshabilitado', cls: 'disabled' },
};

const emptyForm = {
  email: '',
  fullName: '',
  nifNie: '',
  contractType: 'Tiempo completo',
  weeklyHours: 40,
};

export default function Employees() {
  const { user } = useAuth();
  const scope = useOrgScope();

  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [emailStatus, setEmailStatus] = useState(null);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    try {
      const r = await api('GET', `/api/users${scope.qs}`);
      setUsers(r.users);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [scope.ready, scope.qs]);

  useEffect(() => { load(); }, [load]);

  // Se comprueba una vez el estado del SMTP: si las invitaciones no van a salir,
  // más vale avisarlo antes de dar de alta a veinte personas que descubrirlo luego.
  useEffect(() => {
    api('GET', '/api/users/email-status').then(setEmailStatus).catch(() => setEmailStatus(null));
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  /** Envuelve una acción: limpia avisos, marca ocupado y recarga la lista. */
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
    const payload = { ...form, weeklyHours: Number(form.weeklyHours) };
    if (scope.isSuper) payload.orgId = Number(scope.orgId);
    const r = await run(
      () => api('POST', '/api/users', payload),
      'Empleado creado. Se le ha enviado la invitación para definir su contraseña.'
    );
    if (r) setForm(emptyForm);
  }

  async function onSaveEdit(e) {
    e.preventDefault();
    const { id, fullName, nifNie, contractType, weeklyHours, role, maxShiftHours } = editing;
    const r = await run(
      () => api('PUT', `/api/users/${id}`, {
        fullName,
        nifNie,
        contractType,
        weeklyHours: Number(weeklyHours),
        role,
        // Vacío = vuelve al tope de la organización.
        maxShiftHours: maxShiftHours === '' || maxShiftHours === null ? '' : Number(maxShiftHours),
      }),
      'Datos del empleado actualizados. El cambio queda en la auditoría.'
    );
    if (r) setEditing(null);
  }

  const disable = (u) => {
    if (!window.confirm(
      `¿Dar de baja a ${u.fullName}?\n\nNo podrá iniciar sesión, pero sus fichajes se conservan íntegros (la ley obliga a guardarlos 4 años). Podrás reactivarle más adelante.`
    )) return;
    run(() => api('POST', `/api/users/${u.id}/disable`), `${u.fullName} ha sido dado de baja.`);
  };

  const enable = (u) =>
    run(() => api('POST', `/api/users/${u.id}/enable`), `${u.fullName} ha sido reactivado.`);

  const resendInvite = (u) =>
    run(() => api('POST', `/api/users/${u.id}/resend-invite`), `Invitación reenviada a ${u.email}.`);

  const resetPassword = (u) => {
    if (!window.confirm(
      `¿Enviar a ${u.fullName} un enlace para restablecer su contraseña?\n\nSe manda a ${u.email} y caduca en 2 horas. Tú no verás ni fijarás la contraseña.`
    )) return;
    run(
      () => api('POST', `/api/users/${u.id}/reset-password`),
      `Enlace de restablecimiento enviado a ${u.email}.`
    );
  };

  return (
    <>
      <PageHead
        title="Empleados"
        description="Da de alta a las personas de tu organización. Cada una recibe una invitación por correo para definir su propia contraseña; nadie más la conoce."
      />

      <OrgPicker scope={scope} />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        {emailStatus && !emailStatus.ok && (
          <Alert
            kind="warning"
            title={emailStatus.mode === 'dev-log'
              ? 'Los correos no se están enviando (modo desarrollo)'
              : 'El envío de correo no está operativo'}
          >
            {emailStatus.detail}{' '}
            {emailStatus.mode === 'dev-log'
              ? 'Los enlaces de invitación aparecen en el log del servidor.'
              : 'Las invitaciones y los restablecimientos no llegarán hasta que se configure el SMTP.'}
          </Alert>
        )}

        {scope.noOrgs ? (
          <Alert kind="info" title="Todavía no hay organizaciones">
            Da de alta una organización antes de crear empleados.
          </Alert>
        ) : (
          <>
            <div className="card">
              <div className="card__head">
                <div>
                  <div className="card__title">Alta de empleado</div>
                  <p className="card__desc">
                    Los datos identificativos aparecen en el informe para la Inspección: compruébalos antes de guardar.
                  </p>
                </div>
              </div>
              <div className="card__body">
                <form onSubmit={onCreate} noValidate>
                  <div className="form-grid">
                    <Field label="Nombre y apellidos" required htmlFor="fullName">
                      <input id="fullName" required value={form.fullName} onChange={set('fullName')} />
                    </Field>
                    <Field label="Correo electrónico" required htmlFor="email" hint="Ahí recibirá la invitación.">
                      <input id="email" type="email" required value={form.email} onChange={set('email')} />
                    </Field>
                    <Field
                      label="NIF / NIE"
                      required
                      htmlFor="nif"
                      hint="Se comprueba la letra de control: aparece impreso en el informe para la Inspección."
                    >
                      <input id="nif" required placeholder="12345678Z" value={form.nifNie} onChange={set('nifNie')} />
                    </Field>
                    <Field label="Tipo de contrato" htmlFor="contract">
                      <select id="contract" value={form.contractType} onChange={set('contractType')}>
                        {CONTRACTS.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </Field>
                    <Field
                      label="Jornada semanal"
                      htmlFor="hours"
                      hint="Horas teóricas: se usan para calcular su balance."
                    >
                      <input
                        id="hours"
                        type="number"
                        min="1"
                        max="60"
                        step="0.5"
                        value={form.weeklyHours}
                        onChange={set('weeklyHours')}
                      />
                    </Field>
                  </div>
                  <div className="row row--end" style={{ marginTop: '1.1rem' }}>
                    <button className="btn" disabled={busy}>
                      {busy && <span className="spinner" />}
                      <IconMail size={16} />
                      Crear y enviar invitación
                    </button>
                  </div>
                </form>
              </div>
            </div>

            <div className="card card--flush">
              <div className="card__head">
                <div>
                  <div className="card__title">Plantilla</div>
                  <p className="card__desc">{users.length} {users.length === 1 ? 'persona' : 'personas'} en esta organización.</p>
                </div>
              </div>
              <div className="card__body">
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Persona</th>
                        <th>NIF/NIE</th>
                        <th>Jornada</th>
                        <th>Estado</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {users.length === 0 && (
                        <EmptyRow colSpan={5} icon={IconUsers} title="Sin empleados todavía">
                          Usa el formulario de arriba para dar de alta a la primera persona.
                        </EmptyRow>
                      )}
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <div className="strong">{u.fullName}</div>
                            <div className="muted small">{u.email}</div>
                          </td>
                          <td className="time">
                            {u.nifNie || '—'}
                            {u.nifValid === false && (
                              <div
                                className="pill pill--danger"
                                style={{ marginTop: '0.2rem' }}
                                title="La letra de control no corresponde a estos dígitos. Corrígelo: este dato se imprime en el informe para la Inspección."
                              >
                                <IconAlert size={12} />
                                Revisar
                              </div>
                            )}
                          </td>
                          <td>
                            {u.contractType}
                            <div className="muted small">{u.weeklyHours} h/semana</div>
                          </td>
                          <td>
                            <span className={`pill pill--${STATUS[u.status].cls}`}>
                              <span className="pill__dot" />
                              {STATUS[u.status].label}
                            </span>
                            {u.role === 'admin' && (
                              <>
                                {' '}
                                <span className="pill pill--web">Admin</span>
                              </>
                            )}
                          </td>
                          <td>
                            <div className="cell-actions">
                              {u.status !== 'disabled' && u.role !== 'superadmin' && (
                                <button
                                  className="btn btn--secondary btn--sm"
                                  disabled={busy}
                                  onClick={() => setEditing({ ...u })}
                                >
                                  <IconEdit size={14} />
                                  Editar
                                </button>
                              )}
                              {u.status === 'invited' && (
                                <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => resendInvite(u)}>
                                  <IconMail size={14} />
                                  Reenviar
                                </button>
                              )}
                              {u.status === 'active' && (
                                <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => resetPassword(u)}>
                                  <IconKey size={14} />
                                  Contraseña
                                </button>
                              )}
                              {u.status === 'disabled' && (
                                <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => enable(u)}>
                                  <IconRefresh size={14} />
                                  Reactivar
                                </button>
                              )}
                              {u.status !== 'disabled' && u.id !== user.id && (
                                <button className="btn btn--danger btn--sm" disabled={busy} onClick={() => disable(u)}>
                                  <IconX size={14} />
                                  Dar de baja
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
          </>
        )}
      </div>

      {editing && (
        <Modal title={`Editar ${editing.fullName}`} onClose={() => setEditing(null)}>
          <form onSubmit={onSaveEdit} noValidate>
            <div className="card__body">
              <p className="muted small" style={{ marginBottom: '1rem' }}>
                El correo no se puede cambiar: identifica la cuenta y los marcajes ya registrados.
                Todo cambio queda en la auditoría con el valor anterior.
              </p>
              <div className="form-grid">
                <Field label="Nombre y apellidos" required htmlFor="e-name" full>
                  <input
                    id="e-name"
                    required
                    value={editing.fullName}
                    onChange={(e) => setEditing((s) => ({ ...s, fullName: e.target.value }))}
                  />
                </Field>
                <Field label="NIF / NIE" required htmlFor="e-nif">
                  <input
                    id="e-nif"
                    required
                    value={editing.nifNie}
                    onChange={(e) => setEditing((s) => ({ ...s, nifNie: e.target.value }))}
                  />
                </Field>
                <Field label="Jornada semanal" htmlFor="e-hours">
                  <input
                    id="e-hours"
                    type="number"
                    min="1"
                    max="60"
                    step="0.5"
                    value={editing.weeklyHours}
                    onChange={(e) => setEditing((s) => ({ ...s, weeklyHours: e.target.value }))}
                  />
                </Field>
                <Field label="Tipo de contrato" htmlFor="e-contract">
                  <select
                    id="e-contract"
                    value={editing.contractType}
                    onChange={(e) => setEditing((s) => ({ ...s, contractType: e.target.value }))}
                  >
                    {CONTRACTS.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </Field>
                <Field
                  label="Límite de jornada (h)"
                  htmlFor="e-maxshift"
                  hint="Excepción para esta persona (guardias, turnos largos). Vacío = el de la organización. No es su jornada contratada."
                >
                  <input
                    id="e-maxshift"
                    type="number"
                    min="1"
                    max="24"
                    step="0.5"
                    placeholder="Por defecto"
                    value={editing.maxShiftHours ?? ''}
                    onChange={(e) => setEditing((s) => ({ ...s, maxShiftHours: e.target.value }))}
                  />
                </Field>
                <Field
                  label="Rol"
                  htmlFor="e-role"
                  hint={editing.id === user.id
                    ? 'No puedes cambiar tu propio rol.'
                    : 'Un administrador gestiona empleados, subsanaciones e informes.'}
                >
                  <select
                    id="e-role"
                    value={editing.role}
                    disabled={editing.id === user.id}
                    onChange={(e) => setEditing((s) => ({ ...s, role: e.target.value }))}
                  >
                    <option value="employee">Empleado</option>
                    <option value="admin">Administrador</option>
                  </select>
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
