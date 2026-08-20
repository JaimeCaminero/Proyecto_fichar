import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { buildReportData, reportToCsv, reportToPdfStream } from '../services/reportService.js';
import { audit } from '../services/audit.js';
import { dailyBreakdown, dayKeyFn, msToHoursMinutes, msToDecimalHours } from '../services/timeCalc.js';
import { stateFromLastEvent } from '../services/clockState.js';
import { requireStaffRead } from '../middleware/auth.js';
import {
  loadHolidays,
  loadAbsencesForMonth,
  loadOrgCalendar,
  monthlyHours,
} from '../services/hoursReport.js';
import { classifyOvertime, complementaryStatus } from '../services/overtime.js';
import { expectedForMonth } from '../services/workCalendar.js';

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

  // Totalización mensual de ordinarias y extraordinarias (art. 35.5 ET). Depende
  // del calendario laboral, así que se calcula aquí y se le pasa al informe.
  const m = await monthlyHours({ orgId: org.id, user, month, events });
  const data = buildReportData({
    org, user, events, month,
    hours: {
      dailyOrdinaryHours: msToDecimalHours(m.calendar.dailyOrdinaryMs),
      workableDays: m.calendar.workableDays,
      holidayDays: m.calendar.holidayDays,
      absenceDays: m.calendar.absenceDays,
      ordinary: msToHoursMinutes(m.totals.ordinaryMs),
      ordinaryDecimal: msToDecimalHours(m.totals.ordinaryMs),
      extra: msToHoursMinutes(m.totals.overtimeMs),
      extraDecimal: msToDecimalHours(m.totals.overtimeMs),
      nonWorkingDay: msToHoursMinutes(m.totals.nonWorkingDayMs),
      nonWorkingDayDecimal: msToDecimalHours(m.totals.nonWorkingDayMs),
      daysOverLegalDaily: m.totals.daysOverLegalDaily,
      // A tiempo parcial no hay tope anual de extraordinarias que informar: lo
      // que aplica es el tope pactado de complementarias.
      yearlyCap: m.partTime ? null : m.cap,
      partTime: m.partTime,
      complementary: msToHoursMinutes(m.totals.complementaryMs),
      complementaryDecimal: msToDecimalHours(m.totals.complementaryMs),
      complementaryStatus: m.complementary,
    },
  });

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
  requireStaffRead,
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
        `SELECT id, full_name, email, role, status, weekly_hours,
                part_time, complementary_pct
           FROM users
          WHERE org_id = $1 AND status NOT IN ('disabled', 'deleted')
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

      // El acceso de la representación legal a datos de terceros tiene que ser
      // trazable: se registra CADA consulta, no solo la primera.
      if (req.isWorkerRep) {
        await withTransaction(async (client) => {
          await audit(client, {
            orgId,
            actorUserId: req.currentUser.id,
            action: 'worker_rep_access',
            entity: 'report',
            newValue: { month, scope: 'plantilla', people: people.length },
            reason: 'Consulta del registro de jornada por la representación legal (art. 34.9 ET)',
          });
        });
      }

      const todayKey = dayKeyFn(TZ)(now);
      let orgWorkedMs = 0;
      let openJourneys = 0;
      let workingNow = 0;

      // Calendario de la organización y ajustes, una sola vez para toda la plantilla.
      const { workdaysPerWeek } = await loadOrgCalendar(orgId);
      const holidays = await loadHolidays(orgId, month);
      let orgOvertimeMs = 0;
      let orgComplementaryMs = 0;

      const staff = [];
      for (const p of people) {
        const days = dailyBreakdown(byUser.get(p.id) ?? [], { timeZone: TZ, month });
        const monthMs = days.reduce((acc, d) => acc + d.workedMs, 0);
        const today = days.find((d) => d.date === todayKey);
        // Un cierre estimado por el sistema también es una incidencia: hay que
        // confirmarlo o subsanarlo, no es una jornada cerrada por nadie.
        const incidents = days.filter((d) => d.incomplete || d.review || d.autoClosed);

        // Extraordinarias de la persona: hacen falta sus ausencias, porque un día
        // de vacaciones no genera jornada ordinaria que cumplir.
        const absences = await loadAbsencesForMonth(p.id, month);
        const calendar = expectedForMonth({
          month,
          weeklyHours: p.weekly_hours,
          holidays,
          absenceDays: absences,
          workdaysPerWeek,
          until: month === todayKey.slice(0, 7) ? todayKey : null,
        });
        const ot = classifyOvertime({
          days,
          classes: calendar.classes,
          dailyOrdinaryMs: calendar.dailyOrdinaryMs,
          partTime: Boolean(p.part_time),
        });
        orgOvertimeMs += ot.totals.overtimeMs;
        orgComplementaryMs += ot.totals.complementaryMs;

        // A tiempo parcial interesa además si esas complementarias caben en el
        // pacto: pasarse tiene consecuencias, y sin pacto no debería haber ninguna.
        const complementary = p.part_time
          ? complementaryStatus({
              ordinaryHours: msToDecimalHours(ot.totals.ordinaryMs),
              complementaryHours: msToDecimalHours(ot.totals.complementaryMs),
              agreedPct: p.complementary_pct === null ? null : Number(p.complementary_pct),
            })
          : null;

        const last = lastByUser.get(p.id) ?? null;
        const state = stateFromLastEvent(last?.type);
        if (state !== 'out') workingNow++;
        orgWorkedMs += monthMs;
        openJourneys += incidents.filter((d) => d.incomplete).length;

        staff.push({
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
          expectedHours: msToDecimalHours(calendar.expectedMs),
          overtime: msToHoursMinutes(ot.totals.overtimeMs),
          overtimeDecimal: msToDecimalHours(ot.totals.overtimeMs),
          nonWorkingDay: msToHoursMinutes(ot.totals.nonWorkingDayMs),
          daysOverLegalDaily: ot.totals.daysOverLegalDaily,
          partTime: Boolean(p.part_time),
          complementary: msToHoursMinutes(ot.totals.complementaryMs),
          complementaryDecimal: msToDecimalHours(ot.totals.complementaryMs),
          complementaryStatus: complementary,
        });
      }

      res.json({
        month,
        generatedAt: now.toISOString(),
        totals: {
          people: staff.length,
          workingNow,
          openJourneys,
          worked: msToHoursMinutes(orgWorkedMs),
          workedDecimal: msToDecimalHours(orgWorkedMs),
          overtime: msToHoursMinutes(orgOvertimeMs),
          overtimeDecimal: msToDecimalHours(orgOvertimeMs),
          complementary: msToHoursMinutes(orgComplementaryMs),
          complementaryDecimal: msToDecimalHours(orgComplementaryMs),
          partTimePeople: staff.filter((x) => x.partTime).length,
        },
        staff,
        // La interfaz avisa de que es una consulta registrada.
        auditedAccess: Boolean(req.isWorkerRep),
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
  requireStaffRead,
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
        `SELECT id, full_name, nif_nie, contract_type, weekly_hours, part_time, complementary_pct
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

// ---------- Seguimiento del resumen mensual de tiempo parcial ----------
// El art. 12.4.c no se cumple calculando las horas: se cumple ENTREGANDO cada mes
// el resumen a la persona. Esta pantalla dice, mes a mes, a quién se le ha
// emitido y a quién no, para que no se descubra el olvido en una inspección.
reportsRouter.get(
  '/part-time-status',
  requireStaffRead,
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

      const { rows: people } = await query(
        `SELECT id, full_name, nif_nie, contract_type, weekly_hours, status,
                part_time, complementary_pct
           FROM users
          WHERE org_id = $1 AND part_time AND status <> 'deleted'
          ORDER BY full_name ASC`,
        [orgId]
      );

      // Última emisión registrada de cada resumen, del propio registro de
      // auditoría: es la fuente que no se puede alterar.
      const { rows: deliveries } = await query(
        `SELECT target_user_id, MAX(created_at) AS last_at, COUNT(*)::int AS times
           FROM audit_logs
          WHERE org_id = $1 AND action = 'part_time_summary'
            AND new_value->>'month' = $2
          GROUP BY target_user_id`,
        [orgId, month]
      );
      const byUser = new Map(deliveries.map((d) => [d.target_user_id, d]));

      const staff = [];
      for (const p of people) {
        const { rows: events } = await query(
          `SELECT type, event_time, source FROM clock_events
            WHERE user_id = $1
              AND event_time >= (($2::date) - INTERVAL '1 day')
              AND event_time < (($2::date) + INTERVAL '1 month' + INTERVAL '1 day')
            ORDER BY event_time ASC, id ASC`,
          [p.id, `${month}-01`]
        );
        const m = await monthlyHours({ orgId, user: p, month, events });
        const d = byUser.get(p.id) ?? null;

        staff.push({
          id: p.id,
          fullName: p.full_name,
          status: p.status,
          weeklyHours: Number(p.weekly_hours),
          complementaryPct: p.complementary_pct === null ? null : Number(p.complementary_pct),
          ordinary: msToHoursMinutes(m.totals.ordinaryMs),
          ordinaryDecimal: msToDecimalHours(m.totals.ordinaryMs),
          complementary: msToHoursMinutes(m.totals.complementaryMs),
          complementaryDecimal: msToDecimalHours(m.totals.complementaryMs),
          complementaryStatus: m.complementary,
          delivered: Boolean(d),
          deliveredAt: d?.last_at ?? null,
          deliveredTimes: d?.times ?? 0,
        });
      }

      res.json({ month, staff, pending: staff.filter((x) => !x.delivered).length });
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
  requireStaffRead,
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
        'SELECT id, org_id, full_name, nif_nie, contract_type, weekly_hours, part_time, complementary_pct FROM users WHERE id = $1',
        [userId]
      );
      const user = userRes.rows[0];
      if (!user || user.org_id !== orgId) {
        return res.status(404).json({ error: 'Empleado no encontrado en tu organización' });
      }

      const orgRes = await query('SELECT * FROM organizations WHERE id = $1', [orgId]);

      // La generación de informe para Inspección también queda auditada. Y si la
      // persona es a tiempo parcial, esto no es un informe cualquiera: es el
      // resumen mensual que el art. 12.4.c obliga a entregarle junto con el
      // recibo de salarios, así que queda con su propia acción para poder
      // demostrar la entrega.
      await withTransaction(async (client) => {
        await audit(client, {
          orgId,
          actorUserId: req.currentUser.id,
          targetUserId: userId,
          action: user.part_time ? 'part_time_summary' : 'report_generate',
          entity: 'report',
          newValue: user.part_time
            ? { month, format, article: '12.4.c', partTime: true }
            : { month, format },
          reason: user.part_time
            ? 'Emisión del resumen mensual de tiempo parcial (art. 12.4.c ET)'
            : 'Generación de informe de jornada',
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
