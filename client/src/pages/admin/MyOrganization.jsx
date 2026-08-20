import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Alert, Field, PageHead } from '../../components/Ui.jsx';
import { IconCheck, IconDownload } from '../../components/Icons.jsx';

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Datos y ajustes de la propia organización, para su administración.
 *
 * Es la pantalla que faltaba para que un administrador de organización pudiera
 * gestionar de verdad: los datos de su empresa encabezan cada informe que entrega
 * a la Inspección, y hasta ahora solo el superadministrador de la plataforma podía
 * corregirlos.
 */
export default function MyOrganization() {
  const { refreshUser } = useAuth();
  const [form, setForm] = useState(null);
  const [userCount, setUserCount] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(currentMonth);

  const load = useCallback(async () => {
    try {
      const r = await api('GET', '/api/orgs/mine');
      const o = r.organization;
      setUserCount(o.userCount ?? 0);
      setForm({
        name: o.name,
        legalName: o.legalName,
        cif: o.cif,
        ccc: o.ccc || '',
        selfEntryEnabled: o.selfEntryEnabled,
        lunchStart: o.lunchStart,
        lunchEnd: o.lunchEnd,
        autoCloseEnabled: o.autoCloseEnabled,
        maxShiftHours: o.maxShiftHours,
      });
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  async function onSave(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await api('PUT', '/api/orgs/mine', {
        ...form,
        maxShiftHours: Number(form.maxShiftHours),
      });
      setNotice('Datos y ajustes guardados. El cambio queda en la auditoría.');
      // El ajuste de alta manual y el horario de comida viajan en /auth/me: hay que
      // recargarlo para que el formulario de jornada use ya los valores nuevos.
      await refreshUser();
      await load();
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  function downloadOrgReport() {
    window.location.href = `/api/reports/organization?month=${month}`;
  }

  if (!form) {
    return (
      <>
        <PageHead title="Mi organización" />
        {error ? <Alert kind="error">{error}</Alert> : <div className="skeleton" style={{ maxWidth: 300 }} />}
      </>
    );
  }

  return (
    <>
      <PageHead
        title="Mi organización"
        description={`Datos de empresa y ajustes del control horario. ${userCount} ${userCount === 1 ? 'persona' : 'personas'} en plantilla.`}
      />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        <form onSubmit={onSave} noValidate>
          <div className="card">
            <div className="card__head">
              <div>
                <div className="card__title">Datos de la empresa</div>
                <p className="card__desc">
                  Encabezan todos los informes que se entregan a la Inspección de Trabajo, así que
                  tienen que coincidir exactamente con los registrales.
                </p>
              </div>
            </div>
            <div className="card__body">
              <div className="form-grid">
                <Field label="Nombre comercial" required htmlFor="m-name">
                  <input id="m-name" required value={form.name} onChange={set('name')} />
                </Field>
                <Field label="Razón social" required htmlFor="m-legal">
                  <input id="m-legal" required value={form.legalName} onChange={set('legalName')} />
                </Field>
                <Field
                  label="CIF"
                  required
                  htmlFor="m-cif"
                  hint="Se comprueba el dígito de control antes de guardar."
                >
                  <input id="m-cif" required value={form.cif} onChange={set('cif')} />
                </Field>
                <Field label="Código de Cuenta de Cotización" htmlFor="m-ccc">
                  <input id="m-ccc" value={form.ccc} onChange={set('ccc')} />
                </Field>
              </div>
            </div>
          </div>

          <div className="card" style={{ marginTop: '1.1rem' }}>
            <div className="card__head">
              <div>
                <div className="card__title">Ajustes del control horario</div>
                <p className="card__desc">Aplican a toda la plantilla de esta organización.</p>
              </div>
            </div>
            <div className="card__body">
              <div className="switch-row">
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={form.selfEntryEnabled}
                    onChange={set('selfEntryEnabled')}
                  />
                  <span className="switch__track" aria-hidden="true"><span className="switch__knob" /></span>
                  <span className="switch__label">
                    Permitir que cada persona registre sus jornadas a mano
                    <span className="switch__hint">
                      Resuelve los olvidos de fichar sin pasar por administración. Ten en cuenta que
                      una plantilla que puede declarar sus propias horas a posteriori debilita el valor
                      probatorio del registro: si lo desactivas, solo la administración podrá hacerlo.
                      En cualquier caso, toda alta manual queda marcada y auditada.
                    </span>
                  </span>
                </label>
              </div>

              <div className="form-grid" style={{ marginTop: '1.25rem' }}>
                <Field
                  label="Inicio de la pausa de comida"
                  htmlFor="m-lstart"
                  hint="Valor que propone el formulario de jornada."
                >
                  <input id="m-lstart" type="time" value={form.lunchStart} onChange={set('lunchStart')} />
                </Field>
                <Field label="Fin de la pausa de comida" htmlFor="m-lend">
                  <input id="m-lend" type="time" value={form.lunchEnd} onChange={set('lunchEnd')} />
                </Field>
              </div>

              <hr
                style={{
                  margin: '1.75rem 0 1.25rem',
                  border: 0,
                  borderTop: '1px solid var(--line)',
                }}
              />

              <div className="switch-row">
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={form.autoCloseEnabled}
                    onChange={set('autoCloseEnabled')}
                  />
                  <span className="switch__track" aria-hidden="true"><span className="switch__knob" /></span>
                  <span className="switch__label">
                    Cerrar automáticamente las jornadas que nadie cierra
                    <span className="switch__hint">
                      Una jornada abierta cuenta indefinidamente: sin esto, un olvido de fichar la
                      salida puede producir un registro de 50 horas. El cierre se marca como
                      estimación del sistema y la jornada queda pendiente de confirmar, nunca se
                      presenta como un fichaje real.
                    </span>
                  </span>
                </label>
              </div>

              <div className="form-grid" style={{ marginTop: '1.25rem' }}>
                <Field
                  label="Límite de jornada (horas)"
                  htmlFor="m-maxshift"
                  hint="Tope de seguridad, NO la jornada contratada. Debe quedar por encima de la jornada más larga real: si se pone al nivel de la jornada normal, recortaría horas extra efectivamente trabajadas."
                >
                  <input
                    id="m-maxshift"
                    type="number"
                    min="1"
                    max="24"
                    step="0.5"
                    value={form.maxShiftHours}
                    onChange={set('maxShiftHours')}
                    disabled={!form.autoCloseEnabled}
                  />
                </Field>
              </div>
            </div>
            <div className="card__foot row row--end">
              <button className="btn" disabled={busy}>
                {busy && <span className="spinner" />}
                <IconCheck size={16} />
                Guardar cambios
              </button>
            </div>
          </div>
        </form>

        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Informe de toda la plantilla</div>
              <p className="card__desc">
                Un único CSV con el registro de cada persona en el mes elegido. Es lo que suele pedir
                la Inspección cuando no pregunta por un trabajador concreto.
              </p>
            </div>
          </div>
          <div className="card__body row" style={{ alignItems: 'flex-end', gap: '0.75rem' }}>
            <div style={{ minWidth: 170 }}>
              <Field label="Mes" htmlFor="m-month">
                <input
                  id="m-month"
                  type="month"
                  value={month}
                  max={currentMonth()}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </Field>
            </div>
            <button className="btn btn--secondary" onClick={downloadOrgReport}>
              <IconDownload size={16} />
              Descargar CSV
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
