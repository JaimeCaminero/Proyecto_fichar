/**
 * Cálculo de horas clasificadas para un periodo.
 *
 * Centraliza lo que necesitan el resumen mensual del trabajador, el informe para
 * la Inspección y el panel de la organización. Si cada uno lo calculara por su
 * cuenta acabarían discrepando, y una discrepancia entre lo que ve el trabajador
 * y lo que dice el informe entregado a la Inspección es exactamente el problema
 * que este producto tiene que no tener.
 */
import { query } from '../db/pool.js';
import { dailyBreakdown, msToDecimalHours } from './timeCalc.js';
import { absenceDaySet, expectedForMonth } from './workCalendar.js';
import { classifyOvertime, complementaryStatus, yearlyCapStatus } from './overtime.js';

const TZ = 'Europe/Madrid';

/** Festivos de una organización en un rango de meses ('YYYY-MM'). */
export async function loadHolidays(orgId, fromMonth, toMonth = fromMonth) {
  const { rows } = await query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day FROM holidays
      WHERE org_id = $1 AND to_char(day, 'YYYY-MM') BETWEEN $2 AND $3`,
    [orgId, fromMonth, toMonth]
  );
  return new Set(rows.map((r) => r.day));
}

/** Ausencias de una persona que solapan un rango de fechas. */
export async function loadAbsences(userId, fromDay, toDay) {
  const { rows } = await query(
    `SELECT to_char(start_day, 'YYYY-MM-DD') AS start_day,
            to_char(end_day,   'YYYY-MM-DD') AS end_day
       FROM absences
      WHERE user_id = $1 AND start_day <= $3 AND end_day >= $2`,
    [userId, fromDay, toDay]
  );
  return absenceDaySet(rows);
}

/**
 * Ausencias de una persona que solapan un mes ('YYYY-MM').
 *
 * Existe además de `loadAbsences` porque construir el último día del mes a mano
 * no funciona: `2026-02-31` no es una fecha y PostgreSQL rechaza la consulta
 * entera. Aquí el rango lo calcula la propia base con aritmética de intervalos.
 */
export async function loadAbsencesForMonth(userId, month) {
  const { rows } = await query(
    `SELECT to_char(start_day, 'YYYY-MM-DD') AS start_day,
            to_char(end_day,   'YYYY-MM-DD') AS end_day
       FROM absences
      WHERE user_id = $1
        AND start_day < (($2::date) + INTERVAL '1 month')
        AND end_day  >= ($2::date)`,
    [userId, `${month}-01`]
  );
  return absenceDaySet(rows);
}

/** Ajustes de calendario de una organización. */
export async function loadOrgCalendar(orgId) {
  const { rows } = await query(
    'SELECT workdays_per_week, overtime_yearly_cap FROM organizations WHERE id = $1',
    [orgId]
  );
  return {
    workdaysPerWeek: rows[0]?.workdays_per_week ?? 5,
    overtimeYearlyCap: rows[0]?.overtime_yearly_cap ?? 80,
  };
}

/**
 * Horas extraordinarias acumuladas en un año natural.
 *
 * Se recorre mes a mes porque la clasificación depende del calendario de cada mes
 * (festivos, ausencias y días transcurridos). Los eventos llegan ya cargados para
 * no hacer doce consultas.
 */
export async function overtimeForYear({
  events,
  year,
  userId,
  orgId,
  weeklyHours,
  workdaysPerWeek = 5,
  partTime = false,
}) {
  const holidays = await loadHolidays(orgId, `${year}-01`, `${year}-12`);
  const absences = await loadAbsences(userId, `${year}-01-01`, `${year}-12-31`);
  const todayKey = new Date().toLocaleDateString('en-CA');

  let total = 0;
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, '0')}`;
    // Solo lo transcurrido: un mes futuro no ha generado extraordinarias.
    if (month > todayKey.slice(0, 7)) break;

    const days = dailyBreakdown(events, { timeZone: TZ, month });
    if (days.length === 0) continue;

    const calendar = expectedForMonth({
      month,
      weeklyHours,
      holidays,
      absenceDays: absences,
      workdaysPerWeek,
      until: month === todayKey.slice(0, 7) ? todayKey : null,
    });

    const ot = classifyOvertime({
      days,
      classes: calendar.classes,
      dailyOrdinaryMs: calendar.dailyOrdinaryMs,
      partTime,
    });
    // A tiempo parcial no hay extraordinarias que acumular para el tope del
    // art. 35.2: lo que se acumula son complementarias, con su propio límite.
    total += partTime ? ot.totals.complementaryMs : ot.totals.overtimeMs;
  }

  return total;
}

/**
 * Resumen mensual completo de una persona: calendario, jornadas clasificadas,
 * totales y estado del tope anual. Es lo que consume el informe.
 */
export async function monthlyHours({ orgId, user, month, events }) {
  const { workdaysPerWeek, overtimeYearlyCap } = await loadOrgCalendar(orgId);
  const holidays = await loadHolidays(orgId, month);
  const absences = await loadAbsencesForMonth(user.id, month);

  const todayKey = new Date().toLocaleDateString('en-CA');
  const isCurrentMonth = todayKey.startsWith(month);

  const calendar = expectedForMonth({
    month,
    weeklyHours: user.weekly_hours,
    holidays,
    absenceDays: absences,
    workdaysPerWeek,
    until: isCurrentMonth ? todayKey : null,
  });

  const partTime = Boolean(user.part_time);
  const days = dailyBreakdown(events, { timeZone: TZ, month });
  const ot = classifyOvertime({
    days,
    classes: calendar.classes,
    dailyOrdinaryMs: calendar.dailyOrdinaryMs,
    partTime,
  });

  return {
    calendar,
    days: ot.days,
    totals: ot.totals,
    workdaysPerWeek,
    overtimeYearlyCap,
    partTime,
    cap: yearlyCapStatus({
      overtimeHoursYear: msToDecimalHours(ot.totals.overtimeMs),
      cap: overtimeYearlyCap,
    }),
    // Solo tiene sentido a tiempo parcial: el tope de complementarias depende de
    // las ordinarias del propio mes y del pacto de cada persona.
    complementary: partTime
      ? complementaryStatus({
          ordinaryHours: msToDecimalHours(ot.totals.ordinaryMs),
          complementaryHours: msToDecimalHours(ot.totals.complementaryMs),
          agreedPct:
            user.complementary_pct === null || user.complementary_pct === undefined
              ? null
              : Number(user.complementary_pct),
        })
      : null,
  };
}
