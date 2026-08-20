/**
 * Calendario laboral: qué días de un mes le tocaba trabajar a una persona.
 *
 * Antes la jornada prevista se calculaba contando de lunes a viernes, así que en
 * todo mes con festivo o con vacaciones la cifra era falsa. Y sobre esa cifra se
 * apoya el registro de horas extraordinarias del art. 35.5 ET, que tiene
 * consecuencias en nómina: afirmar que alguien excedió su jornada sin saber qué
 * días le correspondía trabajar no es un error de redondeo, es un dato inventado.
 */

/** Días festivos nacionales de fecha fija en España. */
const FIXED_NATIONAL = [
  [1, 1, 'Año Nuevo'],
  [1, 6, 'Epifanía del Señor'],
  [5, 1, 'Fiesta del Trabajo'],
  [8, 15, 'Asunción de la Virgen'],
  [10, 12, 'Fiesta Nacional de España'],
  [11, 1, 'Todos los Santos'],
  [12, 6, 'Día de la Constitución'],
  [12, 8, 'Inmaculada Concepción'],
  [12, 25, 'Natividad del Señor'],
];

/**
 * Domingo de Pascua de un año (algoritmo de Gauss/Meeus para el calendario
 * gregoriano). Hace falta porque el Viernes Santo es festivo nacional y su fecha
 * se mueve cada año.
 */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  // Mediodía UTC: inmune a husos horarios y a cambios de hora.
  return new Date(Date.UTC(year, month - 1, day, 12));
}

const iso = (d) => d.toISOString().slice(0, 10);

/**
 * Festivos nacionales de un año, listos para insertar.
 * No incluye los autonómicos ni los locales: esos los añade cada organización,
 * porque dependen del centro de trabajo.
 */
export function nationalHolidays(year) {
  const out = FIXED_NATIONAL.map(([m, d, name]) => ({
    day: iso(new Date(Date.UTC(year, m - 1, d, 12))),
    name,
    scope: 'nacional',
  }));

  const easter = easterSunday(year);
  const goodFriday = new Date(easter.getTime() - 2 * 86400000);
  out.push({ day: iso(goodFriday), name: 'Viernes Santo', scope: 'nacional' });

  return out.sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Todos los días de un mes 'YYYY-MM' como claves 'YYYY-MM-DD'. */
export function daysOfMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= total; d++) {
    out.push(`${month}-${String(d).padStart(2, '0')}`);
  }
  return out;
}

/** Día de la semana de una clave 'YYYY-MM-DD': 1 = lunes … 7 = domingo. */
export function weekdayOf(dayKey) {
  const d = new Date(`${dayKey}T12:00:00Z`);
  return ((d.getUTCDay() + 6) % 7) + 1;
}

/**
 * Clasifica cada día del mes para una persona concreta.
 *
 * @param {object} p
 * @param {string} p.month              'YYYY-MM'
 * @param {Set<string>} p.holidays      claves 'YYYY-MM-DD' festivas
 * @param {Set<string>} p.absenceDays   claves 'YYYY-MM-DD' de ausencia
 * @param {number} p.workdaysPerWeek    días de la semana que se trabajan (1-7)
 * @param {string} [p.until]            no clasificar más allá de este día
 *                                      (para el mes en curso: lo que ya ha pasado)
 * @returns {Map<string, 'laborable'|'festivo'|'ausencia'|'descanso'|'futuro'>}
 */
export function classifyMonth({
  month,
  holidays = new Set(),
  absenceDays = new Set(),
  workdaysPerWeek = 5,
  until = null,
}) {
  const out = new Map();

  for (const day of daysOfMonth(month)) {
    if (until && day > until) {
      out.set(day, 'futuro');
      continue;
    }
    // El orden importa: una ausencia en festivo sigue siendo festivo, y no debe
    // consumir días de vacaciones ni contar como jornada prevista.
    if (holidays.has(day)) out.set(day, 'festivo');
    else if (weekdayOf(day) > workdaysPerWeek) out.set(day, 'descanso');
    else if (absenceDays.has(day)) out.set(day, 'ausencia');
    else out.set(day, 'laborable');
  }

  return out;
}

/**
 * Jornada prevista del mes: días laborables × jornada diaria ordinaria.
 *
 * @returns {{workableDays:number, holidayDays:number, absenceDays:number,
 *            expectedMs:number, dailyOrdinaryMs:number}}
 */
export function expectedForMonth({
  month,
  weeklyHours,
  holidays,
  absenceDays,
  workdaysPerWeek = 5,
  until = null,
}) {
  const classes = classifyMonth({ month, holidays, absenceDays, workdaysPerWeek, until });
  let workableDays = 0;
  let holidayDays = 0;
  let absent = 0;

  for (const kind of classes.values()) {
    if (kind === 'laborable') workableDays++;
    else if (kind === 'festivo') holidayDays++;
    else if (kind === 'ausencia') absent++;
  }

  const dailyOrdinaryMs = (Number(weeklyHours) / workdaysPerWeek) * 3600000;

  return {
    workableDays,
    holidayDays,
    absenceDays: absent,
    dailyOrdinaryMs,
    expectedMs: workableDays * dailyOrdinaryMs,
    classes,
  };
}

/** Expande los rangos de ausencia a un conjunto de claves de día. */
export function absenceDaySet(rows) {
  const out = new Set();
  for (const r of rows) {
    const from = new Date(`${String(r.start_day).slice(0, 10)}T12:00:00Z`);
    const to = new Date(`${String(r.end_day).slice(0, 10)}T12:00:00Z`);
    for (let d = new Date(from); d <= to; d.setUTCDate(d.getUTCDate() + 1)) {
      out.add(iso(d));
    }
  }
  return out;
}
