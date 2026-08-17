import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate, clockEventTypeSchema } from '../middleware/validate.js';
import { audit } from '../services/audit.js';
import { insertJourney } from '../services/journey.js';
import { journeySchema } from './clock.js';

export const correctionsRouter = Router();

// Solo administradores (y superadmin) corrigen registros
correctionsRouter.use(requireAuth, requireRole('admin', 'superadmin'));

function resolveOrgScope(req, provided) {
  if (req.currentUser.role === 'superadmin') return provided ?? null;
  return req.currentUser.org_id;
}

// ---------- Añadir registro subsanado ----------
// El modelo es append-only: NUNCA se edita ni borra un fichaje.
// La subsanación inserta un NUEVO evento con source='correction' y
// deja constancia en audit_logs con motivo OBLIGATORIO.
const correctionSchema = z.object({
  userId: z.coerce.number().int().positive(),
  type: clockEventTypeSchema,
  // Fecha/hora efectiva del marcaje subsanado (la que debió registrarse)
  eventTime: z.string().datetime({ offset: true, message: 'Fecha/hora ISO 8601 requerida' }),
  reason: z.string().trim().min(10, 'El motivo es obligatorio (mínimo 10 caracteres)').max(500),
  correctsEventId: z.coerce.number().int().positive().optional(),
  orgId: z.coerce.number().int().positive().optional(), // solo superadmin
});

correctionsRouter.post('/', validate(correctionSchema), async (req, res, next) => {
  try {
    const { userId, type, eventTime, reason, correctsEventId } = req.body;
    const orgId = resolveOrgScope(req, req.body.orgId);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const effectiveTime = new Date(eventTime);
    if (Number.isNaN(effectiveTime.getTime())) {
      return res.status(400).json({ error: 'Fecha/hora no válida' });
    }
    if (effectiveTime.getTime() > Date.now()) {
      return res.status(400).json({ error: 'No se pueden subsanar marcajes a fecha futura' });
    }

    const created = await withTransaction(async (client) => {
      // Verificar que el empleado pertenece a la organización del admin
      const userRes = await client.query(
        'SELECT id, org_id, full_name FROM users WHERE id = $1',
        [userId]
      );
      const target = userRes.rows[0];
      if (!target || target.org_id !== orgId) {
        const err = new Error('Empleado no encontrado en tu organización');
        err.statusCode = 404;
        throw err;
      }

      let correctedOldValue = null;
      if (correctsEventId) {
        const evRes = await client.query(
          'SELECT id, type, event_time, source FROM clock_events WHERE id = $1 AND user_id = $2',
          [correctsEventId, userId]
        );
        if (evRes.rowCount === 0) {
          const err = new Error('El evento a corregir no existe para ese empleado');
          err.statusCode = 400;
          throw err;
        }
        correctedOldValue = {
          id: evRes.rows[0].id,
          type: evRes.rows[0].type,
          eventTime: evRes.rows[0].event_time,
          source: evRes.rows[0].source,
        };
      }

      const insertRes = await client.query(
        `INSERT INTO clock_events (org_id, user_id, type, event_time, recorded_at, source, corrects_event_id, ip, user_agent)
         VALUES ($1, $2, $3, $4, NOW(), 'correction', $5, $6, $7)
         RETURNING id, type, event_time`,
        [orgId, userId, type, effectiveTime.toISOString(), correctsEventId ?? null,
         req.ip || null, (req.get('user-agent') || '').slice(0, 300)]
      );
      const newEvent = insertRes.rows[0];

      // Auditoría OBLIGATORIA con motivo
      await audit(client, {
        orgId,
        actorUserId: req.currentUser.id,
        targetUserId: userId,
        action: 'correction_add',
        entity: 'clock_event',
        entityId: newEvent.id,
        oldValue: correctedOldValue,
        newValue: {
          id: newEvent.id,
          type: newEvent.type,
          eventTime: newEvent.event_time,
          source: 'correction',
          correctsEventId: correctsEventId ?? null,
        },
        reason,
      });

      return newEvent;
    });

    res.status(201).json({
      ok: true,
      event: { id: created.id, type: created.type, eventTime: created.event_time },
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Alta manual de una jornada completa de un empleado ----------
// Equivalente al "nuevo registro" de Kimai: un día, hora de entrada, hora de
// salida y pausa de comida opcional. Internamente genera los 2 o 4 marcajes
// correspondientes, todos como 'correction' y bajo una sola entrada de auditoría.
const journeyForEmployeeSchema = journeySchema.extend({
  userId: z.coerce.number().int().positive(),
  orgId: z.coerce.number().int().positive().optional(), // solo superadmin
});

correctionsRouter.post('/journey', validate(journeyForEmployeeSchema), async (req, res, next) => {
  try {
    const orgId = resolveOrgScope(req, req.body.orgId);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const result = await withTransaction(async (client) => {
      const userRes = await client.query('SELECT id, org_id FROM users WHERE id = $1', [
        req.body.userId,
      ]);
      const target = userRes.rows[0];
      if (!target || target.org_id !== orgId) {
        const err = new Error('Empleado no encontrado en tu organización');
        err.statusCode = 404;
        throw err;
      }

      return insertJourney(client, {
        orgId,
        targetUserId: req.body.userId,
        actorUserId: req.currentUser.id,
        selfService: false,
        input: req.body,
        request: { ip: req.ip, userAgent: req.get('user-agent') },
      });
    });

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

// ---------- Historial de un empleado concreto (para decidir correcciones) ----------
correctionsRouter.get('/employee/:userId', async (req, res, next) => {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId)) return res.status(400).json({ error: 'ID no válido' });
    const orgId = resolveOrgScope(req, req.query.orgId ? Number(req.query.orgId) : null);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const userRes = await query('SELECT org_id FROM users WHERE id = $1', [userId]);
    if (userRes.rowCount === 0 || userRes.rows[0].org_id !== orgId) {
      return res.status(404).json({ error: 'Empleado no encontrado en tu organización' });
    }

    const { rows } = await query(
      `SELECT id, type, event_time, source, corrects_event_id
       FROM clock_events WHERE user_id = $1
       ORDER BY event_time DESC, id DESC LIMIT 500`,
      [userId]
    );
    res.json({
      events: rows.map((r) => ({
        id: r.id,
        type: r.type,
        eventTime: r.event_time,
        source: r.source,
        correctsEventId: r.corrects_event_id,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Registro de auditoría (visible para el admin de la org) ----------
correctionsRouter.get('/audit', async (req, res, next) => {
  try {
    const orgId = resolveOrgScope(req, req.query.orgId ? Number(req.query.orgId) : null);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const { rows } = await query(
      `SELECT a.id, a.action, a.entity, a.entity_id, a.old_value, a.new_value, a.reason, a.created_at,
              actor.full_name AS actor_name, target.full_name AS target_name
       FROM audit_logs a
       LEFT JOIN users actor ON actor.id = a.actor_user_id
       LEFT JOIN users target ON target.id = a.target_user_id
       WHERE a.org_id = $1
       ORDER BY a.created_at DESC
       LIMIT 500`,
      [orgId]
    );
    res.json({
      logs: rows.map((r) => ({
        id: r.id,
        action: r.action,
        entity: r.entity,
        entityId: r.entity_id,
        oldValue: r.old_value,
        newValue: r.new_value,
        reason: r.reason,
        createdAt: r.created_at,
        actorName: r.actor_name,
        targetName: r.target_name,
      })),
    });
  } catch (err) {
    next(err);
  }
});
