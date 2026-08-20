import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useOrgScope } from '../../hooks/useOrgScope.js';
import OrgPicker from '../../components/OrgPicker.jsx';
import { Alert, EmptyRow, Field, PageHead } from '../../components/Ui.jsx';
import {
  IconAlert,
  IconCalendarPlus,
  IconCheck,
  IconDownload,
  IconX,
} from '../../components/Icons.jsx';

const KINDS = [
  { value: 'vacaciones', label: 'Vacaciones' },
  { value: 'baja', label: 'Baja' },
  { value: 'permiso', label: 'Permiso' },
  { value: 'otro', label: 'Otro' },
];

const KIND_PILL = {
  vacaciones: 'active',
  baja: 'danger',
  permiso: 'invited',
  otro: 'neutral',
};

const fmtDay = (d) =>
  new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${d}T12:00:00`)
  );

const today = () => new Date().toLocaleDateString('en-CA');

/**
 * Calendario laboral y ausencias.
 *
 * Es lo que hace que la jornada prevista signifique algo. Sin festivos ni
 * vacaciones, el saldo del mes era la resta contra «lunes a viernes» y cualquier
 * cifra de horas extraordinarias resultaba falsa — y esa cifra tiene consecuencias
 * en nómina.
 */
export default function Calendar() {
  const scope = useOrgScope();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [holidays, setHolidays] = useState([]);
  const [absences, setAbsences] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [hForm, setHForm] = useState({ day: '', name: '', scope: 'local' });
  const [aForm, setAForm] = useState({ userId: '', kind: 'vacaciones', startDay: '', endDay: '', note: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    try {
      const sep = scope.qs ? '&' : '?';
      const [h, a, u] = await Promise.all([
        api('GET', `/api/calendar/holidays${scope.qs}${sep}year=${year}`),
        api('GET', `/api/calendar/absences${scope.qs}`),
        api('GET', `/api/users${scope.qs}`),
      ]);
      setHolidays(h.holidays);
      setAbsences(a.absences);
      setEmployees(u.users.filter((x) => x.status !== 'disabled'));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [scope.ready, scope.qs, year]);

  useEffect(() => { load(); }, [load]);

  async function run(fn, msg) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const r = await fn();
      if (msg) setNotice(typeof msg === 'function' ? msg(r) : msg);
      await load();
      return r;
    } catch (err) {
      setError(err.details?.[0]?.message || err.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const orgBody = (extra) => (scope.isSuper ? { ...extra, orgId: Number(scope.orgId) } : extra);

  const importNational = () =>
    run(
      () => api('POST', '/api/calendar/holidays/import', orgBody({ year })),
      (r) =>
        r.added === 0
          ? `Los festivos nacionales de ${year} ya estaban en el calendario.`
          : `Importados ${r.added} festivos nacionales de ${year}.`
    );

  async function addHoliday(e) {
    e.preventDefault();
    const r = await run(
      () => api('POST', '/api/calendar/holidays', orgBody(hForm)),
      'Festivo añadido al calendario.'
    );
    if (r) setHForm({ day: '', name: '', scope: 'local' });
  }

  async function addAbsence(e) {
    e.preventDefault();
    const r = await run(
      () => api('POST', '/api/calendar/absences', orgBody({ ...aForm, userId: Number(aForm.userId) })),
      'Ausencia registrada. Esos días dejan de contar como jornada prevista.'
    );
    if (r) setAForm({ userId: '', kind: 'vacaciones', startDay: '', endDay: '', note: '' });
  }

  const years = [year - 1, year, year + 1];

  return (
    <>
      <PageHead
        title="Calendario y ausencias"
        description="Los festivos y las vacaciones deciden qué días eran laborables. De eso depende la jornada prevista de cada mes y, con ella, el cómputo de horas extraordinarias."
      >
        <button className="btn btn--secondary" onClick={importNational} disabled={busy}>
          {busy && <span className="spinner" />}
          <IconDownload size={16} />
          Importar festivos nacionales
        </button>
      </PageHead>

      <OrgPicker scope={scope} />

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        <Alert kind="info" title="Los nacionales se importan, los demás se añaden a mano">
          Los festivos autonómicos y locales dependen del centro de trabajo, así que no se pueden
          adivinar: consúltalos en el calendario laboral oficial de tu comunidad y añádelos aquí.
        </Alert>

        <div className="grid-2">
          {/* ---------- Festivos ---------- */}
          <div className="card card--flush">
            <div className="card__head">
              <div>
                <div className="card__title">Festivos de {year}</div>
                <p className="card__desc">{holidays.length} días en el calendario.</p>
              </div>
              <div style={{ minWidth: 120 }}>
                <Field label="Año" htmlFor="c-year">
                  <select id="c-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                    {years.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </Field>
              </div>
            </div>

            <div className="card__body">
              <form onSubmit={addHoliday} noValidate>
                <div className="form-grid">
                  <Field label="Día" required htmlFor="h-day">
                    <input
                      id="h-day"
                      type="date"
                      required
                      value={hForm.day}
                      onChange={(e) => setHForm((f) => ({ ...f, day: e.target.value }))}
                    />
                  </Field>
                  <Field label="Nombre" required htmlFor="h-name">
                    <input
                      id="h-name"
                      required
                      placeholder="Ej.: San Isidro"
                      value={hForm.name}
                      onChange={(e) => setHForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </Field>
                  <Field label="Ámbito" htmlFor="h-scope">
                    <select
                      id="h-scope"
                      value={hForm.scope}
                      onChange={(e) => setHForm((f) => ({ ...f, scope: e.target.value }))}
                    >
                      <option value="local">Local</option>
                      <option value="autonomico">Autonómico</option>
                      <option value="nacional">Nacional</option>
                    </select>
                  </Field>
                </div>
                <div className="row row--end" style={{ marginTop: '1rem' }}>
                  <button className="btn btn--sm" disabled={busy}>
                    <IconCalendarPlus size={15} />
                    Añadir festivo
                  </button>
                </div>
              </form>
            </div>

            <div className="card__body" style={{ paddingTop: 0 }}>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Día</th><th>Nombre</th><th>Ámbito</th><th /></tr>
                  </thead>
                  <tbody>
                    {holidays.length === 0 && (
                      <EmptyRow colSpan={4} icon={IconCalendarPlus} title={`Sin festivos en ${year}`}>
                        Empieza importando los nacionales y añade después los de tu comunidad y
                        municipio.
                      </EmptyRow>
                    )}
                    {holidays.map((h) => (
                      <tr key={h.id}>
                        <td className="time">{fmtDay(h.day)}</td>
                        <td>{h.name}</td>
                        <td><span className="pill pill--neutral">{h.scope}</span></td>
                        <td>
                          <div className="cell-actions">
                            <button
                              className="btn btn--danger btn--sm"
                              disabled={busy}
                              onClick={() =>
                                run(() => api('DELETE', `/api/calendar/holidays/${h.id}`), 'Festivo eliminado.')
                              }
                            >
                              <IconX size={14} />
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

          {/* ---------- Ausencias ---------- */}
          <div className="card card--flush">
            <div className="card__head">
              <div>
                <div className="card__title">Ausencias</div>
                <p className="card__desc">
                  Vacaciones, bajas y permisos. Esos días no cuentan como jornada prevista.
                </p>
              </div>
            </div>

            <div className="card__body">
              <form onSubmit={addAbsence} noValidate>
                <div className="form-grid">
                  <Field label="Persona" required htmlFor="a-user" full>
                    <select
                      id="a-user"
                      required
                      value={aForm.userId}
                      onChange={(e) => setAForm((f) => ({ ...f, userId: e.target.value }))}
                    >
                      <option value="">— Selecciona —</option>
                      {employees.map((u) => (
                        <option key={u.id} value={u.id}>{u.fullName}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Tipo" htmlFor="a-kind">
                    <select
                      id="a-kind"
                      value={aForm.kind}
                      onChange={(e) => setAForm((f) => ({ ...f, kind: e.target.value }))}
                    >
                      {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Desde" required htmlFor="a-from">
                    <input
                      id="a-from"
                      type="date"
                      required
                      value={aForm.startDay}
                      onChange={(e) => setAForm((f) => ({ ...f, startDay: e.target.value }))}
                    />
                  </Field>
                  <Field label="Hasta" required htmlFor="a-to">
                    <input
                      id="a-to"
                      type="date"
                      required
                      min={aForm.startDay || undefined}
                      value={aForm.endDay}
                      onChange={(e) => setAForm((f) => ({ ...f, endDay: e.target.value }))}
                    />
                  </Field>
                  <Field label="Nota" htmlFor="a-note" full>
                    <input
                      id="a-note"
                      value={aForm.note}
                      onChange={(e) => setAForm((f) => ({ ...f, note: e.target.value }))}
                    />
                  </Field>
                </div>
                <div className="row row--end" style={{ marginTop: '1rem' }}>
                  <button className="btn btn--sm" disabled={busy || !aForm.userId}>
                    <IconCheck size={15} />
                    Registrar ausencia
                  </button>
                </div>
              </form>
            </div>

            <div className="card__body" style={{ paddingTop: 0 }}>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Persona</th><th>Tipo</th><th>Periodo</th><th /></tr>
                  </thead>
                  <tbody>
                    {absences.length === 0 && (
                      <EmptyRow colSpan={4} icon={IconAlert} title="Sin ausencias registradas">
                        Registra las vacaciones para que el saldo de horas de esas personas no
                        aparezca en negativo.
                      </EmptyRow>
                    )}
                    {absences.map((a) => (
                      <tr key={a.id}>
                        <td className="strong">{a.full_name}</td>
                        <td>
                          <span className={`pill pill--${KIND_PILL[a.kind]}`}>
                            {KINDS.find((k) => k.value === a.kind)?.label ?? a.kind}
                          </span>
                        </td>
                        <td className="time small">
                          {fmtDay(a.start_day)}
                          {a.end_day !== a.start_day && <> → {fmtDay(a.end_day)}</>}
                          {a.end_day >= today() && a.start_day <= today() && (
                            <div><span className="pill pill--active">en curso</span></div>
                          )}
                        </td>
                        <td>
                          <div className="cell-actions">
                            <button
                              className="btn btn--danger btn--sm"
                              disabled={busy}
                              onClick={() =>
                                run(() => api('DELETE', `/api/calendar/absences/${a.id}`), 'Ausencia eliminada.')
                              }
                            >
                              <IconX size={14} />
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
      </div>
    </>
  );
}
