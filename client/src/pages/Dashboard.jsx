import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useClock } from '../context/ClockContext.jsx';
import AppShell from '../components/AppShell.jsx';
import PunchCard from '../components/PunchCard.jsx';
import JourneyForm from '../components/JourneyForm.jsx';
import { Alert, Empty, PageHead } from '../components/Ui.jsx';
import {
  IconCalendarPlus,
  IconClock,
  IconHistory,
  IconPause,
  IconPlay,
  IconShield,
  IconStop,
} from '../components/Icons.jsx';
import { formatHM, formatHMS, formatTimeES, madridDayKey } from '../utils/time.js';

const TYPE_LABEL = {
  in: 'Entrada',
  pause_start: 'Inicio de descanso',
  pause_end: 'Fin de descanso',
  out: 'Salida',
};

const TYPE_ICON = {
  in: IconPlay,
  pause_start: IconPause,
  pause_end: IconPlay,
  out: IconStop,
};

function greeting(date) {
  const h = date.getHours();
  if (h < 12) return 'Buenos días';
  if (h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

/** Lunes a domingo de la semana en la que cae `date` (semana ISO). */
function isoWeekRange(date) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // 0 = lunes
  const monday = new Date(d);
  monday.setDate(d.getDate() - dow);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { monday, sunday };
}

const monthOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export default function Dashboard() {
  const { user } = useAuth();
  const { status, serverNow, busy, punch, refresh: refreshClock, error: clockError } = useClock();

  const [summaries, setSummaries] = useState({});
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualError, setManualError] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  // La semana puede empezar en el mes anterior, así que se piden los meses que
  // toque (uno o dos). Sin esto, el resumen semanal salía corto los primeros días
  // de cada mes.
  const neededMonths = useMemo(() => {
    const { monday, sunday } = isoWeekRange(serverNow);
    return [...new Set([monthOf(monday), monthOf(sunday), monthOf(serverNow)])];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [madridDayKey(serverNow)]);

  const load = useCallback(async () => {
    try {
      const [hist, ...months] = await Promise.all([
        api('GET', '/api/clock/history'),
        ...neededMonths.map((m) => api('GET', `/api/clock/summary?month=${m}`)),
      ]);
      setHistory(hist.events);
      setSummaries(Object.fromEntries(neededMonths.map((m, i) => [m, months[i]])));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [neededMonths]);

  useEffect(() => { load(); }, [load]);

  async function onPunch(type) {
    setNotice('');
    const r = await punch(type);
    if (r) {
      setNotice(`${TYPE_LABEL[type]} registrada a las ${formatTimeES(r.event.eventTime)}.`);
      await load();
    }
  }

  async function submitJourney(payload) {
    setManualError('');
    setManualBusy(true);
    try {
      await api('POST', '/api/clock/journey', payload);
      setManualOpen(false);
      setNotice('Jornada registrada. Queda marcada como declarada y visible para tu administración.');
      await Promise.all([load(), refreshClock()]);
    } catch (err) {
      setManualError(err.details?.[0]?.message || err.message);
    } finally {
      setManualBusy(false);
    }
  }

  const allDays = useMemo(
    () => Object.values(summaries).flatMap((s) => s?.days ?? []),
    [summaries]
  );
  const todayKey = madridDayKey(serverNow);
  const today = allDays.find((d) => d.date === todayKey);
  const currentMonth = summaries[monthOf(serverNow)];

  // Horas de la semana en curso, de lunes a domingo.
  const weekMs = useMemo(() => {
    const { monday, sunday } = isoWeekRange(serverNow);
    const from = madridDayKey(monday);
    const to = madridDayKey(sunday);
    return allDays
      .filter((d) => d.date >= from && d.date <= to)
      .reduce((a, d) => a + d.workedMs, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDays, todayKey]);

  const weeklyGoalMs = (user?.weeklyHours ?? 40) * 3600000;
  const weekPct = Math.min(100, (weekMs / weeklyGoalMs) * 100);

  // Tiempo del tramo abierto, para el resumen de hoy.
  const openMs =
    status?.state !== 'out' && status?.lastEvent
      ? Math.max(0, serverNow.getTime() - new Date(status.lastEvent.eventTime).getTime())
      : 0;
  const todayWorkedMs = (today?.workedMs ?? 0) + (status?.state === 'working' ? openMs : 0);
  const todayBreakMs = (today?.breakMs ?? 0) + (status?.state === 'paused' ? openMs : 0);
  const breakCount = today?.periods?.filter((p) => p.kind === 'break').length ?? 0;

  return (
    <AppShell>
      <PageHead
        title={`${greeting(serverNow)}, ${(user?.fullName ?? '').split(' ')[0]}`}
        description="Este es tu resumen de hoy."
      >
        {user?.org?.selfEntryEnabled && (
          <button
            className="btn btn--secondary"
            onClick={() => { setManualError(''); setManualOpen(true); }}
          >
            <IconCalendarPlus size={16} />
            Añadir jornada
          </button>
        )}
      </PageHead>

      {(error || clockError) && (
        <div style={{ marginBottom: 'var(--gutter)' }}>
          <Alert kind="error">{error || clockError}</Alert>
        </div>
      )}
      {notice && (
        <div style={{ marginBottom: 'var(--gutter)' }}>
          <Alert kind="success">{notice}</Alert>
        </div>
      )}

      <div className="grid-2 grid-2--wide" style={{ alignItems: 'start' }}>
        <PunchCard
          status={status}
          today={today}
          serverNow={serverNow}
          weeklyHours={user?.weeklyHours ?? 40}
          shiftLimit={user?.org?.autoCloseEnabled ? user?.org?.maxShiftHours : null}
          busy={busy}
          onPunch={onPunch}
        />

        <div className="stack">
          <div className="card">
            <div className="card__head">
              <div><div className="card__title">Resumen de hoy</div></div>
              <span className="stat__icon"><IconClock size={20} /></span>
            </div>
            <div className="card__body">
              <div className="preview__row">
                <span className="preview__label">Tiempo efectivo</span>
                <span className="preview__value tnum">{formatHMS(todayWorkedMs)}</span>
              </div>
              <div className="preview__row">
                <span className="preview__label">Descansos</span>
                <span className="preview__value preview__value--muted tnum">
                  {formatHM(todayBreakMs)}
                </span>
              </div>
              <p className="muted small" style={{ marginTop: '1rem' }}>
                {breakCount === 0
                  ? 'Sin descansos registrados hoy.'
                  : `${breakCount} ${breakCount === 1 ? 'descanso' : 'descansos'} registrados hoy.`}
              </p>
            </div>
          </div>

          {/* El diseño incluye esta tarjeta y en nuestro caso no es decorativa:
              la inalterabilidad está forzada en la base de datos. */}
          <div className="card">
            <div className="card__body row" style={{ gap: '1rem', flexWrap: 'nowrap' }}>
              <span className="stat__icon stat__icon--ok"><IconShield size={20} /></span>
              <span style={{ minWidth: 0 }}>
                <span className="label-sm">Registro auditado</span>
                <span className="strong" style={{ display: 'block' }}>
                  Inalterable y trazable
                </span>
                <span className="muted small">
                  Ni tú ni la administración podéis modificar un marcaje: las correcciones
                  añaden un asiento nuevo con su motivo.
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid-2" style={{ marginTop: 'var(--gutter)' }}>
        <div className="card">
          <div className="card__head">
            <div>
              <div className="card__title">Resumen semanal</div>
              <p className="card__desc">De lunes a domingo de esta semana.</p>
            </div>
            <Link className="btn btn--ghost btn--sm" to="/registro">Ver detalle</Link>
          </div>
          <div className="card__body">
            <span className="stat__value" style={{ fontSize: 'var(--text-2xl)' }}>
              {formatHM(weekMs)}
              <span className="stat__unit"> de {user?.weeklyHours ?? 40} h</span>
            </span>
            <span className="meter">
              <span
                className={`meter__fill${weekMs > weeklyGoalMs ? ' meter__fill--over' : ''}`}
                style={{ width: `${weekPct}%` }}
              />
            </span>
            <div className="meter__scale">
              <span>0 h</span>
              <span>{user?.weeklyHours ?? 40} h</span>
            </div>
            {currentMonth && (
              <p className="muted small" style={{ marginTop: '1.25rem' }}>
                Este mes acumulas <strong>{currentMonth.totalWorked}</strong> de{' '}
                {currentMonth.expectedHours} h previstas.
              </p>
            )}
          </div>
        </div>

        <div className="card card--flush">
          <div className="card__head">
            <div>
              <div className="card__title">Actividad reciente</div>
              <p className="card__desc">Tus últimos marcajes, tal y como constan.</p>
            </div>
          </div>
          <div className="card__body">
            {history.length === 0 ? (
              <Empty icon={IconHistory} title="Todavía no tienes marcajes">
                Aquí irá quedando constancia de cada entrada, descanso y salida.
              </Empty>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {history.slice(0, 6).map((ev) => {
                      const Ico = TYPE_ICON[ev.type] ?? IconClock;
                      const isToday = madridDayKey(new Date(ev.eventTime)) === todayKey;
                      return (
                        <tr key={ev.id}>
                          <td style={{ width: 56 }}>
                            <span className="stat__icon" style={{ width: 36, height: 36 }}>
                              <Ico size={16} />
                            </span>
                          </td>
                          <td>
                            <span className="strong" style={{ display: 'block' }}>
                              {TYPE_LABEL[ev.type]}
                            </span>
                            <span className="muted small">
                              {isToday
                                ? 'Hoy'
                                : new Intl.DateTimeFormat('es-ES', {
                                    weekday: 'long', day: 'numeric', month: 'long',
                                  }).format(new Date(ev.eventTime))}
                              {ev.source === 'correction' && ' · declarado'}
                            </span>
                          </td>
                          <td className="time num">{formatTimeES(ev.eventTime)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="card__foot row row--between">
            <span className="muted small">Se conservan 4 años, como exige la ley.</span>
            <Link className="btn btn--ghost btn--sm" to="/registro">Ver todo</Link>
          </div>
        </div>
      </div>

      {manualOpen && (
        <JourneyForm
          title="Añadir una jornada"
          lunch={{
            start: user?.org?.lunchStart ?? '14:00',
            end: user?.org?.lunchEnd ?? '15:00',
          }}
          busy={manualBusy}
          error={manualError}
          onSubmit={submitJourney}
          onClose={() => setManualOpen(false)}
        />
      )}
    </AppShell>
  );
}
