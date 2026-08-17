/**
 * Utilidades de presentación de tiempo para la vista de empleado.
 * Los instantes reales siempre los fija el servidor (UTC); aquí solo se formatean.
 */

const MADRID_DAY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Clave de día civil (YYYY-MM-DD) en Europe/Madrid, el mismo criterio que usa el backend. */
export function madridDayKey(date) {
  return MADRID_DAY_FMT.format(date);
}

/** Duración en ms como «7h 30m». Para totales, no para contadores en vivo. */
export function formatHM(ms) {
  const totalMin = Math.round(Math.abs(ms) / 60000);
  const sign = ms < 0 ? '-' : '';
  return `${sign}${Math.floor(totalMin / 60)}h ${String(totalMin % 60).padStart(2, '0')}m`;
}

/** Formatea una duración en ms como HH:MM:SS (pensado para un tick de 1 s). */
export function formatHMS(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Hora civil (HH:MM:SS) en formato español. */
export function formatTimeES(isoOrDate) {
  return new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(isoOrDate));
}
