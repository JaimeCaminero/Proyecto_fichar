/**
 * Máquina de estados del fichaje.
 *
 * Estados derivados del último evento del usuario:
 *   - 'out'     : fuera de jornada (sin eventos o último = out)
 *   - 'working' : en jornada (último = in | pause_end)
 *   - 'paused'  : en descanso (último = pause_start)
 *
 * Transiciones válidas:
 *   out     -> in
 *   working -> pause_start | out
 *   paused  -> pause_end
 */
export const STATES = { OUT: 'out', WORKING: 'working', PAUSED: 'paused' };

const LAST_EVENT_TO_STATE = {
  in: STATES.WORKING,
  pause_end: STATES.WORKING,
  pause_start: STATES.PAUSED,
  out: STATES.OUT,
};

const ALLOWED = {
  [STATES.OUT]: ['in'],
  [STATES.WORKING]: ['pause_start', 'out'],
  [STATES.PAUSED]: ['pause_end'],
};

export function stateFromLastEvent(lastEventType) {
  if (!lastEventType) return STATES.OUT;
  return LAST_EVENT_TO_STATE[lastEventType] ?? STATES.OUT;
}

export function canTransition(state, eventType) {
  return (ALLOWED[state] || []).includes(eventType);
}

/** Error de dominio para transición inválida. */
export class InvalidTransitionError extends Error {
  constructor(state, eventType) {
    super(`Transición no válida: estado '${state}' no permite el evento '${eventType}'`);
    this.name = 'InvalidTransitionError';
    this.statusCode = 409;
    this.state = state;
    this.eventType = eventType;
  }
}
