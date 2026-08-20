import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate, clockEventTypeSchema } from '../middleware/validate.js';
import {
  stateFromLastEvent,
  canTransition,
  InvalidTransitionError,
} from '../services/clockState.js';
import { dailyBreakdown, msToHoursMinutes, msToDecimalHours } from '../services/timeCalc.js';
import { insertJourney } from '../services/journey.js';
import { expectedForMonth } from '../services/workCalendar.js';
import { classifyOvertime, complementaryStatus, yearlyCapStatus } from '../services/overtime.js';
import { loadAbsencesForMonth, overtimeForYear } from '../services/hoursReport.js';

export const clockRouter = Router();

/** Formulario de jornada manual: horas de pared, no instantes. */
export const journeySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha con formato AAAA-MM-DD'),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora de entrada con formato HH:MM'),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora de salida con formato HH:MM'),
  breakStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().nullable(),
  breakEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional().nullable(),
  reason: z
    .string()
    .trim()
    .min(10, 'Indica el motivo (mínimo 10 caracteres): es lo que justifica el alta manual')
    .max(500),
});

// Todas las rutas de aquí requieren autenticación (empleado o superior)
clockRouter.use(requireAuth, requireRole('employee', 'admin'));

async function getLastEvent(userId, client = null) {
  const q = client ? client.query.bind(client) : query;
  const { rows } = await q(
    `SELECT id, type, event_time FROM clock_events
     WHERE user_id = $1
     ORDER BY event_time DESC, id DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

// ---------- Estado actual del usuario ----------
clockRouter.get('/status', async (req, res, next) => {
  try {
    const last = await getLastEvent(req.currentUser.id);
    const state = stateFromLastEvent(last?.type);
    res.json({
      state,
      allowedActions: {
        in: canTransition(state, 'in'),
        pause_start: canTransition(state, 'pause_start'),
        pause_end: canTransition(state, 'pause_end'),
        out: canTransition(state, 'out'),
      },
      lastEvent: last
        ? { type: last.type, eventTime: last.event_time }
        : null,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Registrar marcaje ----------
// IMPORTANTE: el instante lo fija EXCLUSIVAMENTE el servidor (NOW() de PostgreSQL, UTC).
// Se ignora por completo cualquier hora enviada por el cliente.
const punchSchema = z.object({ type: clockEventTypeSchema });

clockRouter.post('/punch', validate(punchSchema), async (req, res, next) => {
  try {
    const { type } = req.body;
    const userId = req.currentUser.id;

    const created = await withTransaction(async (client) => {
      // Bloqueo a nivel de fila lógica: serializar fichajes concurrentes del usuario
      await client.query('SELECT pg_advisory_xact_lock($1)', [Number(userId)]);

      const last = await getLastEvent(userId, client);
      const state = stateFromLastEvent(last?.type);

      if (!canTransition(state, type)) {
        throw new InvalidTransitionError(state, type);
      }

      const { rows } = await client.query(
        `INSERT INTO clock_events (org_id, user_id, type, event_time, recorded_at, source, ip, user_agent)
         VALUES ($1, $2, $3, NOW(), NOW(), 'web', $4, $5)
         RETURNING id, type, event_time`,
        [
          req.currentUser.org_id,
          userId,
          type,
          req.ip || null,
          (req.get('user-agent') || '').slice(0, 300),
        ]
      );
      return rows[0];
    });

    res.status(201).json({
      ok: true,
      event: { id: created.id, type: created.type, eventTime: created.event_time },
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Alta manual de mi propia jornada ----------
// Para el olvido de fichar. Se guarda como marcaje declarado (source='correction')
// y queda auditado como autoservicio, de forma que la administración lo distingue
// de lo fichado en tiempo real. La organización puede desactivarlo.
clockRouter.post('/journey', validate(journeySchema), async (req, res, next) => {
  try {
    const orgRes = await query(
      'SELECT self_entry_enabled FROM organizations WHERE id = $1',
      [req.currentUser.org_id]
    );
    if (!orgRes.rows[0]?.self_entry_enabled) {
      return res.status(403).json({
        error: 'Tu organización no permite el alta manual de jornadas. Pídelo a la administración.',
      });
    }

    const result = await withTransaction((client) =>
      insertJourney(client, {
        orgId: req.currentUser.org_id,
        targetUserId: req.currentUser.id,
        actorUserId: req.currentUser.id,
        selfService: true,
        input: req.body,
        request: { ip: req.ip, userAgent: req.get('user-agent') },
      })
    );

    res.status(201).json({
      ok: true,
      workedMs: result.workedMs,
      breakMs: result.breakMs,
      endsNextDay: result.endsNextDay,
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Mi historial (el empleado SOLO ve el suyo) ----------
const historySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Formato de mes: YYYY-MM')
    .optional(),
});

clockRouter.get('/history', validate(historySchema, 'query'), async (req, res, next) => {
  try {
    const month = req.validatedQuery?.month;
    let sql = `SELECT id, type, event_time, source
               FROM clock_events
               WHERE user_id = $1`;
    const params = [req.currentUser.id];
    if (month) {
      sql += ` AND event_time >= ($2::date) AND event_time < (($2::date) + INTERVAL '1 month')`;
      params.push(`${month}-01`);
    }
    sql += ' ORDER BY event_time DESC, id DESC LIMIT 500';

    const { rows } = await query(sql, params);
    res.json({
      events: rows.map((r) => ({
        id: r.id,
        type: r.type,
        eventTime: r.event_time,
        source: r.source,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Mi resumen mensual (saldo de horas) ----------
clockRouter.get('/summary', validate(historySchema, 'query'), async (req, res, next) => {
  try {
    const now = new Date();
    const month = req.validatedQuery?.month || `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    // Margen de un día a cada lado: un turno de noche empieza el último día del
    // mes y cierra ya en el siguiente (y al revés). Sin el margen se perdería el
    // marcaje de salida y la jornada contaría 0 horas.
    const { rows } = await query(
      `SELECT type, event_time, source FROM clock_events
       WHERE user_id = $1
         AND event_time >= (($2::date) - INTERVAL '1 day')
         AND event_time < (($2::date) + INTERVAL '1 month' + INTERVAL '1 day')
       ORDER BY event_time ASC, id ASC`,
      [req.currentUser.id, `${month}-01`]
    );

    // Calendario laboral de la persona: sin saber qué días le tocaba trabajar, la
    // jornada prevista y por tanto las horas extraordinarias serían inventadas.
    const orgRow = await query(
      'SELECT workdays_per_week, overtime_yearly_cap FROM organizations WHERE id = $1',
      [req.currentUser.org_id]
    );
    const workdaysPerWeek = orgRow.rows[0]?.workdays_per_week ?? 5;

    const { rows: holidayRows } = await query(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day FROM holidays
        WHERE org_id = $1 AND to_char(day, 'YYYY-MM') = $2`,
      [req.currentUser.org_id, month]
    );
    const holidays = new Set(holidayRows.map((h) => h.day));

    // Una sola implementación del rango del mes: construir el último día a mano
    // («2026-02-31») no es una fecha y tumba la consulta entera.
    const absences = await loadAbsencesForMonth(req.currentUser.id, month);

    // En el mes en curso solo cuenta lo transcurrido: si no, el saldo aparece en
    // negativo el día 1 de cada mes.
    const todayKey = new Date().toLocaleDateString('en-CA');
    const isCurrentMonth = todayKey.startsWith(month);

    const calendar = expectedForMonth({
      month,
      weeklyHours: req.currentUser.weekly_hours,
      holidays,
      absenceDays: absences,
      workdaysPerWeek,
      until: isCurrentMonth ? todayKey : null,
    });

    let workedMs = 0;
    let breakMs = 0;
    const daily = [];
    for (const d of dailyBreakdown(rows, { timeZone: 'Europe/Madrid', month })) {
      workedMs += d.workedMs;
      breakMs += d.breakMs;
      daily.push({
        date: d.date,
        worked: msToHoursMinutes(d.workedMs),
        workedMs: d.workedMs,
        break: msToHoursMinutes(d.breakMs),
        breakMs: d.breakMs,
        incomplete: d.incomplete,
        review: d.review,
        autoClosed: d.autoClosed,
        // Tramos cerrados de la jornada: el frontend los dibuja como línea de
        // tiempo. Se envían como ISO para no depender del reloj del navegador.
        periods: d.periods.map((p) => ({
          kind: p.kind,
          start: new Date(p.start).toISOString(),
          end: new Date(p.end).toISOString(),
        })),
      });
    }

    // Clasificación de horas ordinarias, extraordinarias y trabajo en día no
    // laborable (art. 35.5 ET).
    // Tiempo parcial: el exceso sobre la jornada son horas complementarias
    // (art. 12.4.c ET), no extraordinarias. Son figuras distintas.
    const partTime = Boolean(req.currentUser.part_time);
    const ot = classifyOvertime({
      days: daily,
      classes: calendar.classes,
      dailyOrdinaryMs: calendar.dailyOrdinaryMs,
      partTime,
    });
    const targetMs = calendar.expectedMs;

    // Extraordinarias del año en curso, para el aviso del tope del art. 35.2.
    const yearRes = await query(
      `SELECT type, event_time, source FROM clock_events
        WHERE user_id = $1
          AND event_time >= (date_trunc('year', ($2::date)) - INTERVAL '1 day')
          AND event_time <  (date_trunc('year', ($2::date)) + INTERVAL '1 year')
        ORDER BY event_time ASC, id ASC`,
      [req.currentUser.id, `${month}-01`]
    );
    const overtimeYearMs = await overtimeForYear({
      events: yearRes.rows,
      year: month.slice(0, 4),
      userId: req.currentUser.id,
      orgId: req.currentUser.org_id,
      weeklyHours: req.currentUser.weekly_hours,
      workdaysPerWeek,
      partTime,
    });
    const cap = yearlyCapStatus({
      overtimeHoursYear: msToDecimalHours(overtimeYearMs),
      cap: orgRow.rows[0]?.overtime_yearly_cap ?? 80,
    });

    res.json({
      month,
      totalWorked: msToHoursMinutes(workedMs),
      totalWorkedDecimal: msToDecimalHours(workedMs),
      totalBreak: msToHoursMinutes(breakMs),
      expectedHours: msToDecimalHours(targetMs),
      balanceMs: workedMs - targetMs,
      balance: msToHoursMinutes(workedMs - targetMs),

      // ---- Calendario laboral del mes ----
      calendar: {
        workableDays: calendar.workableDays,
        holidayDays: calendar.holidayDays,
        absenceDays: calendar.absenceDays,
        dailyOrdinaryHours: msToDecimalHours(calendar.dailyOrdinaryMs),
        workdaysPerWeek,
      },

      // ---- Registro de horas extraordinarias (art. 35.5 ET) ----
      overtime: {
        ordinary: msToHoursMinutes(ot.totals.ordinaryMs),
        ordinaryDecimal: msToDecimalHours(ot.totals.ordinaryMs),
        extra: msToHoursMinutes(ot.totals.overtimeMs),
        extraDecimal: msToDecimalHours(ot.totals.overtimeMs),
        nonWorkingDay: msToHoursMinutes(ot.totals.nonWorkingDayMs),
        nonWorkingDayDecimal: msToDecimalHours(ot.totals.nonWorkingDayMs),
        daysOverLegalDaily: ot.totals.daysOverLegalDaily,
        yearlyCap: cap,
      },

      // ---- Tiempo parcial: horas complementarias (art. 12.4.c y 12.5 ET) ----
      // `null` en contratos a jornada completa, donde esta figura no existe.
      partTime,
      complementary: partTime
        ? {
            total: msToHoursMinutes(ot.totals.complementaryMs),
            totalDecimal: msToDecimalHours(ot.totals.complementaryMs),
            yearDecimal: msToDecimalHours(overtimeYearMs),
            ...complementaryStatus({
              ordinaryHours: msToDecimalHours(ot.totals.ordinaryMs),
              complementaryHours: msToDecimalHours(ot.totals.complementaryMs),
              agreedPct:
                req.currentUser.complementary_pct === null ||
                req.currentUser.complementary_pct === undefined
                  ? null
                  : Number(req.currentUser.complementary_pct),
            }),
          }
        : null,

      // Cada jornada lleva ya su clasificación y su desglose de horas.
      days: ot.days,
    });
  } catch (err) {
    next(err);
  }
});
