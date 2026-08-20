import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { buildReportData, reportToCsv, reportToPdfStream } from '../services/reportService.js';
import { audit } from '../services/audit.js';
import { dailyBreakdown, dayKeyFn, msToHoursMinutes, msToDecimalHours } from '../services/timeCalc.js';
import { stateFromLastEvent } from '../services/clockState.js';

const TZ = 'Europe/Madrid';

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Formato de mes: YYYY-MM');
const formatSchema = z.enum(['pdf', 'csv']).default('pdf');

/**
 * Carga los datos y escribe el informe en la respuesta.
 * Margen de un día a cada lado de la ventana: un turno nocturno cierra ya en el
 * día siguiente, y sin su marcaje de salida la jornada contaría 0 horas.
 */
async function streamReport(res, { org, user, month, format }) {
  const { rows: events } = await query(
    `SELECT type, event_time, source FROM clock_events
      WHERE user_id = $1
        AND event_time >= (($2::date) - INTERVAL '1 day')
        AND event_time < (($2::date) + INTERVAL '1 month' + INTERVAL '1 day')
      ORDER BY event_time ASC, id ASC`,
    [user.id, `${month}-01`]
  );

  const data = buildReportData({ org, user, events, month });

  const safeName = user.full_name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_');
  const filename = `registro_jornada_${safeName}_${month}.${format}`;

  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send('﻿' + reportToCsv(data));
  }

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  reportToPdfStream(data).pipe(res);
}

// ---------- Panel de control de la organización (administración) ----------
// Responde a lo primero que pregunta quien gestiona una plantilla: quién está
// trabajando ahora, cuánto lleva cada uno este mes y qué jornadas están sin
// cerrar. Sin esto el administrador tenía que ir empleado por empleado.
const overviewSchema = z.object({
  month: monthSchema.optional(),
  orgId: z.coerce.number().int().positive().optional(), // solo superadmin
});

reportsRouter.get(
  '/overview',
  requireRole('admin', 'superadmin'),
  validate(overviewSchema, 'query'),
  async (req, res, next) => {
    try {
      const orgId =
        req.currentUser.role === 'superadmin'
          ? req.validatedQuery.orgId ?? null
          : req.currentUser.org_id;
      if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

      const now = new Date();
      const month =
        req.validatedQuery.month ||
        `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

      const { rows: people } = await query(
        `SELECT id, full_name, email, role, status, weekly_hours
           FROM users
          WHERE org_id = $1 AND status <> 'disabled'
          ORDER BY full_name ASC`,
        [orgId]
      );

      // Una sola consulta para toda la plantilla, con el día de margen que
      // necesitan los turnos nocturnos.
      const { rows: events } = await query(
        `SELECT user_id, type, event_time, source FROM clock_events
          WHERE org_id = $1
            AND event_time >= (($2::date) - INTERVAL '1 day')
            AND event_time < (($2::date) + INTERVAL '1 month' + INTERVAL '1 day')
          ORDER BY event_time ASC, id ASC`,
        [orgId, `${month}-01`]
      );

      // Último marcaje de cada persona, sin limitarse al mes: si alguien entró
      // ayer y no ha salido, su estado actual sigue siendo "trabajando".
      const { rows: lastEvents } = await query(
        `SELECT DISTINCT ON (user_id) user_id, type, event_time
           FROM clock_events
          WHERE org_id = $1
          ORDER BY user_id, event_time DESC, id DESC`,
        [orgId]
      );
      const lastByUser = new Map(lastEvents.map((e) => [e.user_id, e]));

      const byUser = new Map();
      for (const ev of events) {
        if (!byUser.has(ev.user_id)) byUser.set(ev.user_id, []);
        byUser.get(ev.user_id).push(ev);
      }

      const todayKey = dayKeyFn(TZ)(now);
      let orgWorkedMs = 0;
      let openJourneys = 0;
      let workingNow = 0;

      const staff = people.map((p) => {
        const days = dailyBreakdown(byUser.get(p.id) ?? [], { timeZone: TZ, month });
        const monthMs = days.reduce((acc, d) => acc + d.workedMs, 0);
        const today = days.find((d) => d.date === todayKey);
        // Un cierre estimado por el sistema también es una incidencia: hay que
        // confirmarlo o subsanarlo, no es una jornada cerrada por nadie.
        const incidents = days.filter((d) => d.incomplete || d.review || d.autoClosed);

        const last = lastByUser.get(p.id) ?? null;
        const state = stateFromLastEvent(last?.type);
        if (state !== 'out') workingNow++;
        orgWorkedMs += monthMs;
        openJourneys += incidents.filter((d) => d.incomplete).length;

        return {
          id: p.id,
          fullName: p.full_name,
          email: p.email,
          role: p.role,
          status: p.status,
          weeklyHours: Number(p.weekly_hours),
          state,
          since: last?.event_time ?? null,
          todayMs: today?.workedMs ?? 0,
          today: msToHoursMinutes(today?.workedMs ?? 0),
          monthMs,
          month: msToHoursMinutes(monthMs),
          monthDecimal: msToDecimalHours(monthMs),
          incidentDays: incidents.map((d) => d.date),
        };
      });

      res.json({
        month,
        generatedAt: now.toISOString(),
        totals: {
          people: staff.length,
          workingNow,
          openJourneys,
          worked: msToHoursMinutes(orgWorkedMs),
          workedDecimal: msToDecimalHours(orgWorkedMs),
        },
        staff,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Informe de toda la plantilla en un ZIP de CSV ----------
// La Inspección no pide un empleado, pide el registro de la plantilla en un
// periodo. Se entrega como un único CSV con una sección por persona.
reportsRouter.get(
  '/organization',
  requireRole('admin', 'superadmin'),
  validate(
    z.object({ month: monthSchema, orgId: z.coerce.number().int().positive().optional() }),
    'query'
  ),
  async (req, res, next) => {
    try {
      const { month } = req.validatedQuery;
      const orgId =
        req.currentUser.role === 'superadmin'
          ? req.validatedQuery.orgId ?? null
          : req.currentUser.org_id;
      if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

      const orgRes = await query('SELECT * FROM organizations WHERE id = $1', [orgId]);
      const org = orgRes.rows[0];
      if (!org) return res.status(404).json({ error: 'Organización no encontrada' });

      const { rows: people } = await query(
        `SELECT id, full_name, nif_nie, contract_type, weekly_hours
           FROM users WHERE org_id = $1 AND role <> 'superadmin'
          ORDER BY full_name ASC`,
        [orgId]
      );

      const parts = [];
      for (const user of people) {
        const { rows: events } = await query(
          `SELECT type, event_time, source FROM clock_events
            WHERE user_id = $1
              AND event_time >= (($2::date) - INTERVAL '1 day')
              AND event_time < (($2::date) + INTERVAL '1 month' + INTERVAL '1 day')
            ORDER BY event_time ASC, id ASC`,
          [user.id, `${month}-01`]
        );
        parts.push(reportToCsv(buildReportData({ org, user, events, month })));
      }

      await withTransaction(async (client) => {
        await audit(client, {
          orgId,
          actorUserId: req.currentUser.id,
          action: 'report_generate',
          entity: 'report',
          newValue: { month, format: 'csv', scope: 'organization', people: people.length },
          reason: 'Generación del informe de toda la plantilla',
        });
      });

      const safeOrg = org.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '_');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="registro_jornada_${safeOrg}_${month}.csv"`
      );
      res.send('﻿' + parts.join('\r\n\r\n' + '='.repeat(60) + '\r\n\r\n'));
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Informe de un empleado (administración) ----------
const employeeReportSchema = z.object({
  userId: z.coerce.number().int().positive(),
  month: monthSchema,
  format: formatSchema,
  orgId: z.coerce.number().int().positive().optional(), // solo superadmin
});

reportsRouter.get(
  '/employee',
  requireRole('admin', 'superadmin'),
  validate(employeeReportSchema, 'query'),
  async (req, res, next) => {
    try {
      const { userId, month, format } = req.validatedQuery;
      const orgId =
        req.currentUser.role === 'superadmin'
          ? req.validatedQuery.orgId ?? null
          : req.currentUser.org_id;
      if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

      const userRes = await query(
        'SELECT id, org_id, full_name, nif_nie, contract_type, weekly_hours FROM users WHERE id = $1',
        [userId]
      );
      const user = userRes.rows[0];
      if (!user || user.org_id !== orgId) {
        return res.status(404).json({ error: 'Empleado no encontrado en tu organización' });
      }

      const orgRes = await query('SELECT * FROM organizations WHERE id = $1', [orgId]);

      // La generación de informe para Inspección también queda auditada
      await withTransaction(async (client) => {
        await audit(client, {
          orgId,
          actorUserId: req.currentUser.id,
          targetUserId: userId,
          action: 'report_generate',
          entity: 'report',
          newValue: { month, format },
          reason: 'Generación de informe de jornada',
        });
      });

      await streamReport(res, { org: orgRes.rows[0], user, month, format });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Mi propio informe (derecho del trabajador a obtener copia) ----------
// Art. 34.9 ET: la persona trabajadora tiene derecho de acceso a su registro.
// Verlo en pantalla no basta como "copia": aquí se descarga el mismo documento
// que recibiría la Inspección, pero limitado a sus propios datos.
const myReportSchema = z.object({ month: monthSchema, format: formatSchema });

reportsRouter.get('/mine', validate(myReportSchema, 'query'), async (req, res, next) => {
  try {
    const { month, format } = req.validatedQuery;
    const user = req.currentUser;
    if (!user.org_id) {
      return res.status(400).json({ error: 'Tu cuenta no tiene organización asignada' });
    }

    const orgRes = await query('SELECT * FROM organizations WHERE id = $1', [user.org_id]);

    await streamReport(res, {
      org: orgRes.rows[0],
      // req.currentUser ya trae estos campos con los nombres de la tabla
      user: {
        id: user.id,
        full_name: user.full_name,
        nif_nie: user.nif_nie,
        contract_type: user.contract_type,
        weekly_hours: user.weekly_hours,
      },
      month,
      format,
    });
  } catch (err) {
    next(err);
  }
});
