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

export const clockRouter = Router();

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
      `SELECT type, event_time FROM clock_events
       WHERE user_id = $1
         AND event_time >= (($2::date) - INTERVAL '1 day')
         AND event_time < (($2::date) + INTERVAL '1 month' + INTERVAL '1 day')
       ORDER BY event_time ASC, id ASC`,
      [req.currentUser.id, `${month}-01`]
    );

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
        // Tramos cerrados de la jornada: el frontend los dibuja como línea de
        // tiempo. Se envían como ISO para no depender del reloj del navegador.
        periods: d.periods.map((p) => ({
          kind: p.kind,
          start: new Date(p.start).toISOString(),
          end: new Date(p.end).toISOString(),
        })),
      });
    }

    // Jornada teórica: weekly_hours / 5 días * días laborables del mes transcurridos
    const weeklyHours = Number(req.currentUser.weekly_hours);
    const dailyTargetMs = (weeklyHours / 5) * 3600000;
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const isCurrentMonth = y === now.getUTCFullYear() && m === now.getUTCMonth() + 1;
    const lastDay = isCurrentMonth ? now.getUTCDate() : daysInMonth;
    let workdays = 0;
    for (let d = 1; d <= lastDay; d++) {
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      if (dow !== 0 && dow !== 6) workdays++;
    }
    const targetMs = workdays * dailyTargetMs;

    res.json({
      month,
      totalWorked: msToHoursMinutes(workedMs),
      totalWorkedDecimal: msToDecimalHours(workedMs),
      totalBreak: msToHoursMinutes(breakMs),
      expectedHours: msToDecimalHours(targetMs),
      balanceMs: workedMs - targetMs,
      balance: msToHoursMinutes(workedMs - targetMs),
      days: daily,
    });
  } catch (err) {
    next(err);
  }
});
