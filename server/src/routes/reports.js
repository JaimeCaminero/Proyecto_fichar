import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { buildReportData, reportToCsv, reportToPdfStream } from '../services/reportService.js';
import { audit } from '../services/audit.js';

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
    `SELECT type, event_time FROM clock_events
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
