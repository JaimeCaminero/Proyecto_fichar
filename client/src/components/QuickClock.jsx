import { useClock } from '../context/ClockContext.jsx';
import { IconPause, IconPlay, IconStop } from './Icons.jsx';
import { formatHMS } from '../utils/time.js';

/**
 * Acciones de fichaje de la barra superior, disponibles desde cualquier pantalla
 * como en el diseño.
 *
 * Solo se muestran las transiciones que la máquina de estados admite en cada
 * momento: ofrecer «Salida» a quien no ha entrado sería un botón que solo sirve
 * para dar un error. El botón activo va en esmeralda, el color reservado para
 * «en curso», y lleva el contador del tramo abierto.
 */
export default function QuickClock() {
  const { canClock, state, allowed, lastEvent, serverNow, busy, punch } = useClock();

  if (!canClock) return null;

  const openMs =
    state !== 'out' && lastEvent
      ? Math.max(0, serverNow.getTime() - new Date(lastEvent.eventTime).getTime())
      : 0;

  return (
    <div className="topbar__actions">
      {state !== 'out' && (
        <span className={`state-chip state-chip--${state}`}>
          <span className="live-dot" />
          <span className="tnum">{formatHMS(openMs)}</span>
        </span>
      )}

      {allowed.in && (
        <button className="btn btn--active" disabled={busy} onClick={() => punch('in')}>
          {busy ? <span className="spinner" /> : <IconPlay size={16} />}
          Entrar
        </button>
      )}
      {allowed.pause_start && (
        <button className="btn btn--secondary" disabled={busy} onClick={() => punch('pause_start')}>
          <IconPause size={16} />
          Descanso
        </button>
      )}
      {allowed.pause_end && (
        <button className="btn btn--active" disabled={busy} onClick={() => punch('pause_end')}>
          <IconPlay size={16} />
          Reanudar
        </button>
      )}
      {allowed.out && (
        <button className="btn btn--secondary" disabled={busy} onClick={() => punch('out')}>
          <IconStop size={16} />
          Salir
        </button>
      )}
    </div>
  );
}
