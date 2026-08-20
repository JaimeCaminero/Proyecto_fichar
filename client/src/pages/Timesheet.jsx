import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useClock } from '../context/ClockContext.jsx';
import AppShell from '../components/AppShell.jsx';
import JourneyForm from '../components/JourneyForm.jsx';
import { Alert, EmptyRow, Field, PageHead } from '../components/Ui.jsx';
import {
  IconAlert,
  IconCalendarPlus,
  IconClock,
  IconDownload,
  IconFile,
} from '../components/Icons.jsx';
import { formatHM, formatTimeES, madridDayKey } from '../utils/time.js';

const PER_PAGE = 10;

/** Últimos 12 meses, del más reciente al más antiguo. */
function recentMonths(count = 12) {
  const out = [];
  const d = new Date();
  d.setDate(1);
  for (let i = 0; i < count; i++) {
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(d);
    out.push({ value, label: label.charAt(0).toUpperCase() + label.slice(1) });
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

const fmtDayLong = (dayKey) =>
  new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${dayKey}T12:00:00`)
  );

/** Entrada, salida y marca (+1) si la jornada cerró al día siguiente. */
function shiftEdges(day) {
  const work = day.periods.filter((p) => p.kind === 'work');
  if (work.length === 0) return { entry: '—', exit: '—' };
  const entry = formatTimeES(work[0].start);
  const lastEnd = day.periods.reduce(
    (max, p) => (new Date(p.end) > new Date(max) ? p.end : max),
    day.periods[0].end
  );
  const crossed = madridDayKey(new Date(lastEnd)) !== day.date;
  return {
    entry,
    exit: day.incomplete ? 'SIN SALIDA' : `${formatTimeES(lastEnd)}${crossed ? ' (+1)' : ''}`,
  };
}

/**
 * Registro de horas de la propia persona: el mes que elija, con el detalle de
 * cada jornada y la posibilidad de descargarlo.
 *
 * Es la pantalla que materializa el derecho de acceso del art. 34.9: ver el
 * registro y obtener copia sin pasar por administración.
 */
export default function Timesheet() {
  const { user } = useAuth();
  const { refresh: refreshClock } = useClock();
  const months = useMemo(() => recentMonths(12), []);

  const [month, setMonth] = useState(months[0].value);
  const [summary, setSummary] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api('GET', `/api/clock/summary?month=${month}`);
      setSummary(r);
      setPage(1);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { load(); }, [load]);

  async function submitJourney(payload) {
    setFormError('');
    setBusy(true);
    try {
      await api('POST', '/api/clock/journey', payload);
      setFormOpen(false);
      setNotice('Jornada registrada. Queda marcada como declarada y visible para tu administración.');
      await load();
      await refreshClock();
    } catch (err) {
      setFormError(err.details?.[0]?.message || err.message);
    } finally {
      setBusy(false);
    }
  }

  const days = summary?.days ?? [];
  const totalPages = Math.max(1, Math.ceil(days.length / PER_PAGE));
  const shown = days.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const workedMs = days.reduce((a, d) => a + d.workedMs, 0);
  const expectedMs = (summary?.expectedHours ?? 0) * 3600000;
  const balanceMs = summary?.balanceMs ?? 0;
  const incidents = days.filter((d) => d.incomplete || d.review || d.autoClosed);
  const pct = expectedMs > 0 ? Math.min(100, (workedMs / expectedMs) * 100) : 0;
  // Tiempo parcial: el exceso sobre la jornada son complementarias, no
  // extraordinarias (art. 12.4.c ET), y la ficha lo tiene que decir así.
  const partTime = Boolean(summary?.partTime);
  const comp = summary?.complementary ?? null;

  function download(format) {
    window.location.href = `/api/reports/mine?month=${month}&format=${format}`;
  }

  return (
    <AppShell>
      <PageHead
        title="Registro de horas"
        description={`Tus jornadas registradas. Elige el mes que quieras consultar y descarga el documento cuando lo necesites.`}
      >
        <button
          className="btn btn--secondary"
          onClick={() => { setFormError(''); setFormOpen(true); }}
          disabled={!user?.org?.selfEntryEnabled}
          title={
            user?.org?.selfEntryEnabled
              ? undefined
              : 'Tu organización no permite el alta manual: pídelo a administración'
          }
        >
          <IconCalendarPlus size={16} />
          Añadir jornada
        </button>
        <button className="btn" onClick={() => download('pdf')}>
          <IconDownload size={16} />
          Descargar para Inspección
        </button>
      </PageHead>

      <div className="stack">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        <div className="row row--between">
          <div style={{ minWidth: 220 }}>
            <Field label="Mes" htmlFor="ts-month">
              <select id="ts-month" value={month} onChange={(e) => setMonth(e.target.value)}>
                {months.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </Field>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={() => download('csv')}>
            <IconFile size={15} />
            Exportar CSV
          </button>
        </div>

        <div className="stats">
          <div className="stat">
            <div className="stat__head">
              <div>
                <span className="stat__label">Horas efectivas</span>
                <span className="stat__value">
                  {summary?.totalWorkedDecimal ?? 0}
                  <span className="stat__unit"> / {summary?.expectedHours ?? 0} h</span>
                </span>
              </div>
              <span className="stat__icon"><IconClock size={20} /></span>
            </div>
            <span className="meter">
              <span className="meter__fill" style={{ width: `${pct}%` }} />
            </span>
            <div className="meter__scale">
              <span>0 h</span>
              <span>{summary?.expectedHours ?? 0} h previstas</span>
            </div>
          </div>

          {/* A tiempo parcial esto no son extraordinarias —no existen en ese
              contrato— sino complementarias, con su propio pacto y su propio
              tope. Llamarlas por su nombre importa: se retribuyen distinto. */}
          {partTime ? (
            <div className="stat">
              <div className="stat__head">
                <div>
                  <span className="stat__label">Horas complementarias</span>
                  <span className="stat__value">{summary?.complementary?.total ?? '—'}</span>
                  <span className="stat__meta">
                    {comp?.agreed
                      ? `Art. 12.4.c ET · pacto hasta el ${comp.limitPct}% de tus ordinarias`
                      : 'Art. 12.5 ET: requieren pacto escrito'}
                  </span>
                </div>
                <span
                  className={`stat__icon stat__icon--${
                    comp?.exceeded || comp?.withoutAgreement ? 'warn' : 'ok'
                  }`}
                >
                  <IconAlert size={20} />
                </span>
              </div>
              {comp && comp.limit > 0 && (
                <>
                  <span className="meter">
                    <span
                      className={`meter__fill${comp.exceeded ? ' meter__fill--over' : ''}`}
                      style={{ width: `${comp.pct}%` }}
                    />
                  </span>
                  <div className="meter__scale">
                    <span>{comp.used} h este mes</span>
                    <span>tope {comp.limit} h</span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="stat">
              <div className="stat__head">
                <div>
                  <span className="stat__label">Horas extraordinarias</span>
                  <span className="stat__value">{summary?.overtime?.extra ?? '—'}</span>
                  <span className="stat__meta">
                    {summary?.overtime?.nonWorkingDayDecimal
                      ? `Además ${summary.overtime.nonWorkingDay} en día no laborable`
                      : 'Art. 35.5 ET: se totalizan cada mes'}
                  </span>
                </div>
                <span
                  className={`stat__icon stat__icon--${
                    summary?.overtime?.extraDecimal > 0 ? 'warn' : 'ok'
                  }`}
                >
                  <IconAlert size={20} />
                </span>
              </div>
              {summary?.overtime?.yearlyCap && (
                <>
                  <span className="meter">
                    <span
                      className={`meter__fill${summary.overtime.yearlyCap.exceeded ? ' meter__fill--over' : ''}`}
                      style={{ width: `${summary.overtime.yearlyCap.pct}%` }}
                    />
                  </span>
                  <div className="meter__scale">
                    <span>{summary.overtime.yearlyCap.used} h este año</span>
                    <span>tope {summary.overtime.yearlyCap.cap} h</span>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="stat">
            <div className="stat__head">
              <div>
                <span className="stat__label">Balance del mes</span>
                <span className="stat__value">{summary?.balance ?? '—'}</span>
                <span className={`stat__meta stat__meta--${balanceMs >= 0 ? 'ok' : 'warn'}`}>
                  {balanceMs >= 0 ? 'Por encima de lo previsto' : 'Por debajo de lo previsto'}
                </span>
              </div>
              <span className={`stat__icon stat__icon--${balanceMs >= 0 ? 'ok' : 'warn'}`}>
                <IconClock size={20} />
              </span>
            </div>
            <p className="stat__meta">
              {summary?.calendar
                ? `${summary.calendar.workableDays} días laborables · ` +
                  `${summary.calendar.holidayDays} festivos · ` +
                  `${summary.calendar.absenceDays} de ausencia`
                : 'Frente a tu jornada de contrato.'}
            </p>
          </div>

          <div className="stat">
            <div className="stat__head">
              <div>
                <span className="stat__label">Incidencias</span>
                <span className="stat__value">{incidents.length}</span>
                <span className={`stat__meta stat__meta--${incidents.length ? 'alert' : 'ok'}`}>
                  {incidents.length
                    ? 'Jornadas sin cerrar o con marcaje anómalo'
                    : 'Ninguna: el mes está completo'}
                </span>
              </div>
              <span className={`stat__icon stat__icon--${incidents.length ? 'alert' : 'ok'}`}>
                <IconAlert size={20} />
              </span>
            </div>
          </div>
        </div>

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Detalle por jornada</div>
              <p className="card__desc">
                Un turno de noche aparece como una sola jornada, en su día de entrada, con la salida
                marcada (+1).
              </p>
            </div>
          </div>
          <div className="card__body">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Entrada</th>
                    <th>Salida</th>
                    <th>Descansos</th>
                    <th>Efectivas</th>
                    <th>Extra</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr>
                      <td colSpan={7}><span className="skeleton" style={{ maxWidth: 320 }} /></td>
                    </tr>
                  )}
                  {!loading && days.length === 0 && (
                    <EmptyRow colSpan={7} icon={IconClock} title="Sin jornadas este mes">
                      Cuando registres tu primera entrada aparecerá aquí el detalle diario.
                    </EmptyRow>
                  )}
                  {!loading && shown.map((d) => {
                    const { entry, exit } = shiftEdges(d);
                    return (
                      <tr
                        key={d.date}
                        className={
                          d.incomplete || d.review || d.autoClosed ? 'is-flagged' : undefined
                        }
                      >
                        <td className="strong">{fmtDayLong(d.date)}</td>
                        <td className="time">{entry}</td>
                        <td className="time">{exit}</td>
                        <td className="time muted">{d.breakMs > 0 ? formatHM(d.breakMs) : '—'}</td>
                        <td className="time strong">{d.worked}</td>
                        <td className="time">
                          {d.complementaryMs > 0 ? (
                            <span
                              className="pill pill--invited"
                              title="Horas complementarias: exceden tu jornada a tiempo parcial (art. 12.4.c ET)."
                            >
                              {formatHM(d.complementaryMs)}
                            </span>
                          ) : d.overtimeMs > 0 ? (
                            <span className="pill pill--invited">{formatHM(d.overtimeMs)}</span>
                          ) : d.nonWorkingMs > 0 ? (
                            <span
                              className="pill pill--web"
                              title="Trabajo en día festivo, de descanso o de ausencia. Se totaliza aparte de las extraordinarias."
                            >
                              {formatHM(d.nonWorkingMs)} no laborable
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          {d.incomplete ? (
                            <span className="pill pill--invited">Sin cerrar</span>
                          ) : d.autoClosed ? (
                            <span
                              className="pill pill--danger"
                              title="Nadie fichó la salida: el sistema la estimó al alcanzar el límite de jornada. Pide una subsanación si la hora no es correcta."
                            >
                              Salida estimada
                            </span>
                          ) : d.review ? (
                            <span className="pill pill--invited">Revisar</span>
                          ) : (
                            <span className="pill pill--approved">Registrada</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {days.length > 0 && (
            <div className="table-foot">
              <span>
                Mostrando {(page - 1) * PER_PAGE + 1} a {Math.min(page * PER_PAGE, days.length)} de{' '}
                {days.length} jornadas
              </span>
              {totalPages > 1 && (
                <div className="pager">
                  <button onClick={() => setPage((p) => p - 1)} disabled={page === 1}>
                    Anterior
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => (
                    <button
                      key={i}
                      className={page === i + 1 ? 'is-active' : undefined}
                      onClick={() => setPage(i + 1)}
                    >
                      {i + 1}
                    </button>
                  ))}
                  <button onClick={() => setPage((p) => p + 1)} disabled={page === totalPages}>
                    Siguiente
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {formOpen && (
        <JourneyForm
          title="Añadir una jornada"
          lunch={{
            start: user?.org?.lunchStart ?? '14:00',
            end: user?.org?.lunchEnd ?? '15:00',
          }}
          busy={busy}
          error={formError}
          onSubmit={submitJourney}
          onClose={() => setFormOpen(false)}
        />
      )}
    </AppShell>
  );
}
