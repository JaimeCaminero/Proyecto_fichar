import DayTimeline from './DayTimeline.jsx';
import { IconPause, IconPlay, IconStop } from './Icons.jsx';
import { formatHMS, formatTimeES, madridDayKey } from '../utils/time.js';

const ACTIONS = [
  { type: 'in', label: 'Registrar entrada', cls: 'in', Icon: IconPlay },
  { type: 'pause_start', label: 'Iniciar descanso', cls: 'pause', Icon: IconPause },
  { type: 'pause_end', label: 'Fin del descanso', cls: 'resume', Icon: IconPlay },
  { type: 'out', label: 'Registrar salida', cls: 'out', Icon: IconStop },
];

/**
 * Tarjeta de fichaje: el centro de la aplicación para un empleado.
 *
 * Decisiones:
 * - Una sola cifra protagonista (el tiempo trabajado hoy). El resto de números
 *   viven en tiles más pequeños, para que no compitan.
 * - De los cuatro botones, solo el que la máquina de estados permite va en color
 *   sólido; los demás quedan tenues. Cuatro botones igual de llamativos obligan a
 *   pensar cuál toca; así el gesto correcto es evidente de un vistazo.
 * - El tramo abierto se mide contra la hora del servidor (`serverNow`), nunca
 *   contra el reloj del equipo.
 * - Si el último marcaje es de un día anterior, no se inventa tiempo: se avisa.
 */
export default function PunchCard({ status, today, serverNow, busy, onPunch }) {
  const state = status?.state ?? 'out';
  const lastEvent = status?.lastEvent ?? null;
  const lastEventDate = lastEvent ? new Date(lastEvent.eventTime) : null;

  const staleOpenDay =
    state !== 'out' &&
    lastEventDate !== null &&
    madridDayKey(lastEventDate) !== madridDayKey(serverNow);

  const openMs =
    !staleOpenDay && state !== 'out' && lastEventDate
      ? Math.max(0, serverNow.getTime() - lastEventDate.getTime())
      : 0;

  const workedTodayMs = (today?.workedMs ?? 0) + (state === 'working' ? openMs : 0);
  const currentBreakMs = state === 'paused' ? openMs : 0;

  const mode = staleOpenDay ? 'stale' : state;
  const allowed = status?.allowedActions ?? {};

  const openSegment =
    !staleOpenDay && state !== 'out' && lastEventDate
      ? { kind: state === 'paused' ? 'break' : 'work', start: lastEventDate.getTime() }
      : null;

  return (
    <section className={`punchcard is-${mode}`} aria-label="Fichaje">
      <div className="punchcard__top">
        <div>
          <span className="hero-label">Tiempo trabajado hoy</span>
        </div>
        <div className="punchcard__clock">
          <div className="punchcard__clock-time">{formatTimeES(serverNow)}</div>
          <div className="punchcard__clock-label">Hora oficial del servidor</div>
        </div>
      </div>

      <div className="punchcard__hero">
        <span className="hero-value" role="timer" aria-label={`Tiempo trabajado hoy: ${formatHMS(workedTodayMs)}`}>
          {formatHMS(workedTodayMs)}
        </span>

        <p className="hero-note">
          {mode === 'working' && (
            <>
              <span className="live-dot" />
              En jornada desde las {formatTimeES(lastEventDate)}
            </>
          )}
          {mode === 'paused' && (
            <>
              <span className="live-dot" />
              En descanso · <span className="tnum">{formatHMS(currentBreakMs)}</span>
            </>
          )}
          {mode === 'stale' && (
            <>Tienes una jornada sin cerrar del {formatTimeES(lastEventDate)}. Pide a tu administración que la subsane.</>
          )}
          {mode === 'out' && (workedTodayMs > 0 ? <>Jornada de hoy finalizada</> : <>Registra tu entrada para empezar</>)}
        </p>

        {(today?.periods?.length > 0 || openSegment) && (
          <div style={{ marginTop: '1.1rem' }}>
            <DayTimeline periods={today?.periods ?? []} openSegment={openSegment} now={serverNow} />
          </div>
        )}
      </div>

      <div className="punchcard__actions">
        {ACTIONS.map(({ type, label, cls, Icon }) => {
          const can = !!allowed[type];
          return (
            <button
              key={type}
              type="button"
              className={`punch punch--${cls}${can ? ' is-allowed' : ''}`}
              disabled={busy || !can}
              onClick={() => onPunch(type)}
            >
              <Icon size={18} />
              {label}
            </button>
          );
        })}
      </div>

      <p className="punchcard__note">
        Los marcajes se sellan con la hora del servidor (UTC), no con la de este equipo, y una vez
        registrados no se pueden modificar ni borrar.
      </p>
    </section>
  );
}
