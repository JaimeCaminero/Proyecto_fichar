/**
 * Cálculo de horas trabajadas a partir de la secuencia de eventos de un día.
 *
 * Suma tramos [in|pause_end -> pause_start|out] como tiempo efectivo y
 * [pause_start -> pause_end] como descanso. Eventos huérfanos se reportan
 * como "incomplete" para revisión del administrador (nunca se inventan datos).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function toMs(t) {
  return new Date(t).getTime();
}

/**
 * @param {Array<{type:string, event_time:string|Date}>} events ordenados por event_time
 * @returns {{workedMs:number, breakMs:number, periods:Array, incomplete:boolean}}
 */
export function computeDay(events) {
  let workedMs = 0;
  let breakMs = 0;
  const periods = [];
  let open = null; // { type: 'work'|'break', start: ms }

  for (const ev of events) {
    const t = toMs(ev.event_time);
    switch (ev.type) {
      case 'in':
      case 'pause_end': {
        if (open?.type === 'break') {
          breakMs += t - open.start;
          periods.push({ kind: 'break', start: open.start, end: t });
        }
        open = { type: 'work', start: t };
        break;
      }
      case 'pause_start': {
        if (open?.type === 'work') {
          workedMs += t - open.start;
          periods.push({ kind: 'work', start: open.start, end: t });
        }
        open = { type: 'break', start: t };
        break;
      }
      case 'out': {
        if (open?.type === 'work') {
          workedMs += t - open.start;
          periods.push({ kind: 'work', start: open.start, end: t });
        } else if (open?.type === 'break') {
          breakMs += t - open.start;
          periods.push({ kind: 'break', start: open.start, end: t });
        }
        open = null;
        break;
      }
    }
  }

  return { workedMs, breakMs, periods, incomplete: open !== null };
}

/** Agrupa eventos (ordenados) por día civil en una zona horaria dada. */
export function groupByDay(events, timeZone = 'Europe/Madrid') {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const days = new Map();
  for (const ev of events) {
    const key = fmt.format(new Date(ev.event_time)); // YYYY-MM-DD
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(ev);
  }
  return days;
}

export function msToHoursMinutes(ms) {
  const totalMinutes = Math.round(ms / 60000);
  const sign = totalMinutes < 0 ? '-' : '';
  const abs = Math.abs(totalMinutes);
  return `${sign}${Math.floor(abs / 60)}h ${String(abs % 60).padStart(2, '0')}m`;
}

export function msToDecimalHours(ms) {
  return Math.round((ms / 3600000) * 100) / 100;
}

export { DAY_MS };
