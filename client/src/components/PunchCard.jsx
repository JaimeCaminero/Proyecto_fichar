import ClockRing from './ClockRing.jsx';
import DayTimeline from './DayTimeline.jsx';
import { IconEdit, IconPause, IconPlay } from './Icons.jsx';
import { formatHMS, formatTimeES, madridDayKey } from '../utils/time.js';

/** Acción principal de cada estado: la única transición que el servidor acepta. */
const PRIMARY = {
  out: { type: 'in', label: 'Entrar', icon: 'play' },
  working: { type: 'out', label: 'Salir', icon: 'stop' },
  paused: { type: 'pause_end', label: 'Reanudar', icon: 'resume' },
};

const STATE_LABEL = {
  out: 'Fuera de jornada',
  working: 'Trabajando',
  paused: 'En descanso',
  stale: 'Jornada sin cerrar',
};

/**
 * Tarjeta de fichaje: el centro de la aplicación para un empleado.
 *
 * Decisiones:
 * - El anillo lleva la acción principal dentro y mide el avance de la jornada.
 *   El descanso queda como acción secundaria porque modifica una jornada que ya
 *   está abierta, no la empieza ni la termina.
 * - Una sola cifra protagonista (el tiempo trabajado hoy).
 * - El tramo abierto se mide contra la hora del servidor (`serverNow`), nunca
 *   contra el reloj del equipo.
 * - Si el último marcaje es de un día anterior, no se inventa tiempo: se avisa y
 *   se ofrece registrar la jornada a mano.
 */
export default function PunchCard({
  status,
  today,
  serverNow,
  weeklyHours = 40,
  shiftLimit = null,
  busy,
  onPunch,
  onManualEntry,
}) {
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
  const primary = PRIMARY[state] ?? PRIMARY.out;

  // Jornada teórica del día: el contrato semanal repartido en cinco días.
  const dailyTargetMs = (weeklyHours / 5) * 3600000;
  const progress = dailyTargetMs > 0 ? workedTodayMs / dailyTargetMs : 0;

  const openSegment =
    !staleOpenDay && state !== 'out' && lastEventDate
      ? { kind: state === 'paused' ? 'break' : 'work', start: lastEventDate.getTime() }
      : null;

  const remainingMs = Math.max(0, dailyTargetMs - workedTodayMs);

  // Hora a la que el sistema cerraría la jornada si nadie ficha la salida. Se avisa
  // antes de que pase: un cierre estimado obliga después a subsanar.
  const autoCloseAt =
    shiftLimit && state !== 'out' && lastEventDate && !staleOpenDay && today?.periods
      ? new Date(
          (today.periods.length
            ? Math.min(...today.periods.map((p) => new Date(p.start).getTime()))
            : lastEventDate.getTime()) + shiftLimit * 3600000
        )
      : null;

  return (
    <section className={`punchcard is-${mode}`} aria-label="Fichaje">
      <header className="punchcard__bar">
        <span className={`state-chip state-chip--${mode}`}>
          {(mode === 'working' || mode === 'paused') && <span className="live-dot" />}
          {STATE_LABEL[mode]}
        </span>
        <span className="punchcard__clock">
          <span className="punchcard__clock-time">{formatTimeES(serverNow)}</span>
          <span className="punchcard__clock-label">Hora oficial del servidor</span>
        </span>
      </header>

      <div className="punchcard__main">
        <ClockRing
          progress={progress}
          over={progress > 1}
          state={mode}
          action={primary}
          disabled={!allowed[primary.type]}
          busy={busy}
          onAction={() => onPunch(primary.type)}
        />

        <div className="punchcard__readout">
          <span className="hero-label">Tiempo trabajado hoy</span>
          <span
            className="hero-value"
            role="timer"
            aria-label={`Tiempo trabajado hoy: ${formatHMS(workedTodayMs)}`}
          >
            {formatHMS(workedTodayMs)}
          </span>

          <p className="hero-note">
            {mode === 'working' && <>Desde las {formatTimeES(lastEventDate)}</>}
            {mode === 'paused' && (
              <>
                Descanso actual <span className="tnum">{formatHMS(currentBreakMs)}</span>
              </>
            )}
            {mode === 'stale' && <>El último marcaje es del {formatTimeES(lastEventDate)}</>}
            {mode === 'out' && (workedTodayMs > 0 ? <>Jornada finalizada</> : <>Sin fichar todavía</>)}
          </p>

          <p className="hero-target">
            {progress >= 1 ? (
              <>
                Jornada completa · <strong>{formatHMS(workedTodayMs - dailyTargetMs)}</strong> por encima
              </>
            ) : (
              <>
                Quedan <strong>{formatHMS(remainingMs)}</strong> de las{' '}
                {formatHMS(dailyTargetMs)} previstas
              </>
            )}
          </p>

          <div className="punchcard__secondary">
            {/* El descanso solo aparece cuando la jornada está abierta: ofrecerlo
                apagado el resto del tiempo es ruido. */}
            {allowed.pause_start && (
              <button
                type="button"
                className="btn btn--secondary"
                disabled={busy}
                onClick={() => onPunch('pause_start')}
              >
                <IconPause size={16} />
                Iniciar descanso
              </button>
            )}
            {allowed.pause_end && (
              <button
                type="button"
                className="btn btn--secondary"
                disabled={busy}
                onClick={() => onPunch('pause_end')}
              >
                <IconPlay size={16} />
                Fin del descanso
              </button>
            )}
            {onManualEntry && (
              <button type="button" className="btn btn--ghost" onClick={onManualEntry}>
                <IconEdit size={16} />
                Registrar jornada a mano
              </button>
            )}
          </div>
        </div>
      </div>

      {(today?.periods?.length > 0 || openSegment) && (
        <div className="punchcard__timeline">
          <DayTimeline periods={today?.periods ?? []} openSegment={openSegment} now={serverNow} />
        </div>
      )}

      <p className="punchcard__note">
        {autoCloseAt ? (
          <>
            Si no fichas la salida, el sistema cerrará la jornada a las{' '}
            <strong>{formatTimeES(autoCloseAt)}</strong> ({shiftLimit} h de límite) y quedará
            pendiente de confirmar. Los marcajes se sellan con la hora del servidor y no se pueden
            modificar ni borrar.
          </>
        ) : (
          <>
            Los marcajes se sellan con la hora del servidor (UTC), no con la de este equipo, y una
            vez registrados no se pueden modificar ni borrar.
          </>
        )}
      </p>
    </section>
  );
}
