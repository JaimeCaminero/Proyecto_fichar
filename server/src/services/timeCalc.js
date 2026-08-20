/**
 * Cálculo de horas trabajadas a partir de la secuencia de eventos de fichaje.
 *
 * Suma tramos [in|pause_end -> pause_start|out] como tiempo efectivo y
 * [pause_start -> pause_end] como descanso. Eventos huérfanos se reportan
 * como "incomplete" para revisión del administrador (nunca se inventan datos).
 *
 * IMPORTANTE — turnos que cruzan medianoche: los tramos se calculan sobre la
 * secuencia COMPLETA de eventos, no día a día, y toda la jornada se imputa al
 * día civil (Europe/Madrid) de su ENTRADA. Así un turno de 22:00 a 06:00 aparece
 * como una sola jornada de 8 horas en el día en que se entró, que es el criterio
 * habitual del registro de jornada y lo que espera leer la Inspección.
 *
 * Agrupar los eventos por día ANTES de calcular (implementación anterior) partía
 * el tramo entrada/salida en dos días y daba 0 horas trabajadas en ambos.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Un tramo más largo que esto es casi con seguridad un marcaje olvidado, no una
 * jornada real (el máximo legal ordinario es muy inferior, y las guardias más
 * largas del sector sanitario no llegan a 24h seguidas). El tiempo se cuenta
 * igual —nunca se destruye un registro— pero el día se marca para revisión.
 */
const MAX_SEGMENT_MS = 20 * 60 * 60 * 1000;

function toMs(t) {
  return new Date(t).getTime();
}

/**
 * Desplazamiento de una zona horaria (en ms) en un instante concreto.
 * Se obtiene de `Intl`, así que sigue las reglas reales de horario de verano sin
 * necesidad de una tabla propia ni de una dependencia externa.
 */
function zoneOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
    .formatToParts(date)
    .reduce((acc, p) => ((acc[p.type] = p.value), acc), {});

  const asIfUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    // `hour12: false` puede devolver "24" para medianoche en algunos entornos.
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second)
  );
  return asIfUtc - date.getTime();
}

/**
 * Convierte una hora de pared («14 de agosto a las 08:00 en Madrid») al instante
 * UTC que le corresponde.
 *
 * Es lo que necesita el registro manual de jornada: el formulario recoge la hora
 * del reloj de la pared y en base de datos todo se guarda en UTC. Interpretarla
 * como UTC directamente desplazaría cada marcaje una o dos horas según la época
 * del año.
 *
 * @param {string} dateStr 'YYYY-MM-DD'
 * @param {string} timeStr 'HH:MM'
 * @returns {Date}
 */
export function wallTimeToUtc(dateStr, timeStr, timeZone = 'Europe/Madrid') {
  const naive = new Date(`${dateStr}T${timeStr}:00Z`);
  if (Number.isNaN(naive.getTime())) {
    throw new Error(`Fecha u hora no válidas: ${dateStr} ${timeStr}`);
  }

  // Primera aproximación con el desplazamiento en el instante provisional y
  // segunda pasada porque el desplazamiento puede cambiar entre ambos (las noches
  // en que se cambia la hora). Con dos iteraciones converge siempre.
  const first = zoneOffsetMs(naive, timeZone);
  let utc = new Date(naive.getTime() - first);
  const second = zoneOffsetMs(utc, timeZone);
  if (second !== first) utc = new Date(naive.getTime() - second);
  return utc;
}

/** Devuelve una función que da la clave de día civil (YYYY-MM-DD) en una zona horaria. */
export function dayKeyFn(timeZone = 'Europe/Madrid') {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (dateOrMs) => fmt.format(new Date(dateOrMs));
}

/**
 * Calcula los tramos de toda la secuencia y los reparte por día civil.
 *
 * @param {Array<{type:string, event_time:string|Date}>} events ordenados ascendentemente
 * @param {string} timeZone zona horaria para el día civil
 * @returns {Map<string, {date:string, workedMs:number, breakMs:number, periods:Array,
 *                        incomplete:boolean, review:boolean, eventCount:number}>}
 */
export function computeDays(events, timeZone = 'Europe/Madrid') {
  const keyOf = dayKeyFn(timeZone);
  const days = new Map();

  const day = (key) => {
    if (!days.has(key)) {
      days.set(key, {
        date: key,
        workedMs: 0,
        breakMs: 0,
        periods: [],
        incomplete: false,
        review: false,
        // Un cierre estimado por el sistema (source='auto') no es un fichaje: la
        // jornada queda marcada para que el informe pueda decirlo en lugar de
        // presentarla como una jornada normal.
        autoClosed: false,
        eventCount: 0,
      });
    }
    return days.get(key);
  };

  // Día al que se imputa la jornada en curso: el de su entrada. Se mantiene hasta
  // la salida, así los tramos posteriores a medianoche siguen contando en ese día.
  let shiftDay = null;
  let open = null; // { kind: 'work'|'break', start: ms }

  /** Cierra el tramo abierto en `endMs` e imputa su duración al día de la jornada. */
  const close = (endMs) => {
    if (!open) return;
    const d = day(shiftDay);
    const ms = endMs - open.start;
    d.periods.push({
      kind: open.kind,
      start: open.start,
      end: endMs,
      crossesMidnight: keyOf(endMs) !== shiftDay,
    });
    if (ms > MAX_SEGMENT_MS) d.review = true;
    if (open.kind === 'work') d.workedMs += ms;
    else d.breakMs += ms;
    open = null;
  };

  /**
   * Descarta un tramo abierto incoherente (p.ej. dos entradas seguidas, que solo
   * puede ocurrir vía subsanación porque la máquina de estados lo impide).
   * Se mantiene el criterio histórico "gana el último", pero el día queda
   * marcado para revisión: hay tiempo sin imputar y alguien debe mirarlo.
   */
  const discard = () => {
    if (!open) return;
    day(shiftDay).review = true;
    open = null;
  };

  for (const ev of events) {
    const t = toMs(ev.event_time);
    // Una jornada nueva fija el día de imputación; si ya hay una abierta, se mantiene.
    if (shiftDay === null) shiftDay = keyOf(t);
    const d = day(shiftDay);
    d.eventCount++;
    if (ev.source === 'auto') d.autoClosed = true;

    switch (ev.type) {
      case 'in':
      case 'pause_end': {
        if (open?.kind === 'break') close(t);
        else discard();
        open = { kind: 'work', start: t };
        break;
      }
      case 'pause_start': {
        if (open?.kind === 'work') close(t);
        else discard();
        open = { kind: 'break', start: t };
        break;
      }
      case 'out': {
        close(t);
        shiftDay = null; // la jornada queda cerrada; la siguiente abrirá otro día
        break;
      }
    }
  }

  // Tramo que nunca se cerró: no se inventa tiempo, se marca el día para subsanar.
  if (open) {
    const d = day(shiftDay);
    d.incomplete = true;
    d.openSince = open.start;
    d.openKind = open.kind;
  }

  return days;
}

/**
 * Agregado de una secuencia de eventos (todos los días juntos).
 * Mantiene la forma de retorno histórica; útil para un único día.
 */
export function computeDay(events, timeZone = 'Europe/Madrid') {
  let workedMs = 0;
  let breakMs = 0;
  let incomplete = false;
  let review = false;
  let autoClosed = false;
  const periods = [];

  for (const d of computeDays(events, timeZone).values()) {
    workedMs += d.workedMs;
    breakMs += d.breakMs;
    incomplete = incomplete || d.incomplete;
    review = review || d.review;
    autoClosed = autoClosed || d.autoClosed;
    periods.push(...d.periods);
  }
  periods.sort((a, b) => a.start - b.start);

  return { workedMs, breakMs, periods, incomplete, review, autoClosed };
}

/** Lista de días ordenada, opcionalmente limitada a un mes YYYY-MM. */
export function dailyBreakdown(events, { timeZone = 'Europe/Madrid', month = null } = {}) {
  const rows = [...computeDays(events, timeZone).values()].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0
  );
  // Un tramo iniciado el último día del mes anterior se imputa a ese mes, no a este.
  return month ? rows.filter((r) => r.date.startsWith(`${month}-`)) : rows;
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

export { DAY_MS, MAX_SEGMENT_MS };
