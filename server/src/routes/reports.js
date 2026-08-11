import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { buildReportData, reportToCsv, reportToPdfStream } from '../services/reportService.js';
import { audit } from '../services/audit.js';

export const reportsRouter = Router();

reportsRouter.use(requireAuth, requireRole('admin', 'superadmin'));

const reportQuerySchema = z.object({
  userId: z.coerce.number().int().positive(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Formato de mes: YYYY-MM'),
  format: z.enum(['pdf', 'csv']).default('pdf'),
  orgId: z.coerce.number().int().positive().optional(), // solo superadmin
});

reportsRouter.get('/employee', validate(reportQuerySchema, 'query'), async (req, res, next) => {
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
    const org = orgRes.rows[0];

    // Margen de un día a cada lado para capturar turnos que cruzan medianoche
    const { rows: events } = await query(
      `SELECT type, event_time FROM clock_events
       WHERE user_id = $1
         AND event_time >= (($2::date) - INTERVAL '1 day')
         AND event_time < (($2::date) + INTERVAL '1 month' + INTERVAL '1 day')
       ORDER BY event_time ASC, id ASC`,
      [userId, `${month}-01`]
    );

    const data = buildReportData({ org, user, events, month });

    // La generación de informe para inspección también queda auditada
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
    const pdf = reportToPdfStream(data);
    pdf.pipe(res);
  } catch (err) {
    next(err);
  }
});
