/**
 * Calendario laboral y ausencias.
 *
 * Sin esto la jornada prevista se calculaba contando de lunes a viernes, así que
 * en cualquier mes con festivo o con vacaciones el saldo era falso — y sobre ese
 * saldo se apoya el registro de horas extraordinarias del art. 35.5 ET.
 */
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { audit } from '../services/audit.js';
import { nationalHolidays } from '../services/workCalendar.js';

export const calendarRouter = Router();

calendarRouter.use(requireAuth);

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha con formato AAAA-MM-DD');
const yearSchema = z.coerce.number().int().min(2000).max(2100);

/** El admin opera sobre su organización; el superadmin debe indicar cuál. */
function resolveOrg(req, provided) {
  if (req.currentUser.role === 'superadmin') return provided ?? null;
  return req.currentUser.org_id;
}

// =====================================================================
//  Festivos
// =====================================================================

// Cualquier persona con sesión puede consultar el calendario de su organización:
// necesita saber qué días eran laborables para entender su propio saldo.
calendarRouter.get('/holidays', async (req, res, next) => {
  try {
    const orgId =
      req.currentUser.role === 'superadmin'
        ? (req.query.orgId ? Number(req.query.orgId) : null)
        : req.currentUser.org_id;
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const year = req.query.year ? Number(req.query.year) : new Date().getFullYear();
    const { rows } = await query(
      `SELECT id, to_char(day, 'YYYY-MM-DD') AS day, name, scope
         FROM holidays
        WHERE org_id = $1 AND EXTRACT(YEAR FROM day) = $2
        ORDER BY day ASC`,
      [orgId, year]
    );
    res.json({ year, holidays: rows });
  } catch (err) {
    next(err);
  }
});

const holidaySchema = z.object({
  day: daySchema,
  name: z.string().trim().min(2).max(120),
  scope: z.enum(['nacional', 'autonomico', 'local']).default('local'),
  orgId: z.coerce.number().int().positive().optional(),
});

calendarRouter.post(
  '/holidays',
  requireRole('admin', 'superadmin'),
  validate(holidaySchema),
  async (req, res, next) => {
    try {
      const orgId = resolveOrg(req, req.body.orgId);
      if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

      const inserted = await withTransaction(async (client) => {
        const r = await client.query(
          `INSERT INTO holidays (org_id, day, name, scope) VALUES ($1, $2, $3, $4)
           RETURNING id, to_char(day, 'YYYY-MM-DD') AS day, name, scope`,
          [orgId, req.body.day, req.body.name, req.body.scope]
        );
        await audit(client, {
          orgId,
          actorUserId: req.currentUser.id,
          action: 'holiday_add',
          entity: 'holiday',
          entityId: r.rows[0].id,
          newValue: r.rows[0],
          reason: 'Alta de día festivo en el calendario laboral',
        });
        return r.rows[0];
      });

      res.status(201).json({ ok: true, holiday: inserted });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Ese día ya está marcado como festivo' });
      }
      next(err);
    }
  }
);

calendarRouter.delete('/holidays/:id', requireRole('admin', 'superadmin'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID no válido' });

    await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT org_id, to_char(day, 'YYYY-MM-DD') AS day, name FROM holidays WHERE id = $1`,
        [id]
      );
      const h = rows[0];
      if (!h) {
        const e = new Error('Festivo no encontrado');
        e.statusCode = 404;
        throw e;
      }
      if (req.currentUser.role === 'admin' && h.org_id !== req.currentUser.org_id) {
        const e = new Error('No puedes tocar el calendario de otra organización');
        e.statusCode = 403;
        throw e;
      }
      await client.query('DELETE FROM holidays WHERE id = $1', [id]);
      await audit(client, {
        orgId: h.org_id,
        actorUserId: req.currentUser.id,
        action: 'holiday_remove',
        entity: 'holiday',
        entityId: id,
        oldValue: { day: h.day, name: h.name },
        reason: 'Baja de día festivo del calendario laboral',
      });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Importa los festivos nacionales de un año.
 *
 * Los nacionales son iguales para todo el país y su fecha es conocida (el Viernes
 * Santo se calcula), así que teclearlos a mano solo invita a errores. Los
 * autonómicos y locales los añade la organización, porque dependen del centro.
 */
calendarRouter.post(
  '/holidays/import',
  requireRole('admin', 'superadmin'),
  validate(z.object({ year: yearSchema, orgId: z.coerce.number().int().positive().optional() })),
  async (req, res, next) => {
    try {
      const orgId = resolveOrg(req, req.body.orgId);
      if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

      const candidates = nationalHolidays(req.body.year);

      const added = await withTransaction(async (client) => {
        const out = [];
        for (const h of candidates) {
          // ON CONFLICT DO NOTHING: reimportar no debe duplicar ni pisar un festivo
          // que la organización haya renombrado.
          const r = await client.query(
            `INSERT INTO holidays (org_id, day, name, scope) VALUES ($1, $2, $3, 'nacional')
             ON CONFLICT (org_id, day) DO NOTHING
             RETURNING to_char(day, 'YYYY-MM-DD') AS day, name`,
            [orgId, h.day, h.name]
          );
          if (r.rowCount > 0) out.push(r.rows[0]);
        }
        await audit(client, {
          orgId,
          actorUserId: req.currentUser.id,
          action: 'holidays_import',
          entity: 'holiday',
          newValue: { year: req.body.year, added: out.length, days: out.map((d) => d.day) },
          reason: `Importación de festivos nacionales de ${req.body.year}`,
        });
        return out;
      });

      res.json({ ok: true, added: added.length, holidays: added });
    } catch (err) {
      next(err);
    }
  }
);

// =====================================================================
//  Ausencias
// =====================================================================

// Un empleado ve las suyas; la administración las de toda la plantilla.
calendarRouter.get('/absences', async (req, res, next) => {
  try {
    const esGestor = ['admin', 'superadmin', 'worker_rep'].includes(req.currentUser.role);
    const orgId =
      req.currentUser.role === 'superadmin'
        ? (req.query.orgId ? Number(req.query.orgId) : null)
        : req.currentUser.org_id;
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const params = [orgId];
    let sql = `SELECT a.id, a.user_id, u.full_name, a.kind,
                      to_char(a.start_day, 'YYYY-MM-DD') AS start_day,
                      to_char(a.end_day,   'YYYY-MM-DD') AS end_day,
                      a.note, a.created_at
                 FROM absences a JOIN users u ON u.id = a.user_id
                WHERE a.org_id = $1`;

    // Un empleado solo ve las suyas, pase lo que pase en la query.
    if (!esGestor) {
      params.push(req.currentUser.id);
      sql += ` AND a.user_id = $${params.length}`;
    } else if (req.query.userId) {
      params.push(Number(req.query.userId));
      sql += ` AND a.user_id = $${params.length}`;
    }

    sql += ' ORDER BY a.start_day DESC LIMIT 500';
    const { rows } = await query(sql, params);
    res.json({ absences: rows });
  } catch (err) {
    next(err);
  }
});

const absenceSchema = z.object({
  userId: z.coerce.number().int().positive(),
  kind: z.enum(['vacaciones', 'baja', 'permiso', 'otro']),
  startDay: daySchema,
  endDay: daySchema,
  note: z.string().trim().max(300).optional().default(''),
  orgId: z.coerce.number().int().positive().optional(),
});

// Solo la administración: una ausencia reduce la jornada prevista, así que si la
// pudiera dar de alta cualquiera se podría maquillar un defecto de horas.
calendarRouter.post(
  '/absences',
  requireRole('admin', 'superadmin'),
  validate(absenceSchema),
  async (req, res, next) => {
    try {
      const orgId = resolveOrg(req, req.body.orgId);
      if (!orgId) return res.status(400).json({ error: 'Falta orgId' });
      if (req.body.endDay < req.body.startDay) {
        return res.status(400).json({ error: 'La fecha de fin no puede ser anterior a la de inicio' });
      }

      const created = await withTransaction(async (client) => {
        const u = await client.query('SELECT id, org_id, full_name FROM users WHERE id = $1', [
          req.body.userId,
        ]);
        if (!u.rows[0] || u.rows[0].org_id !== orgId) {
          const e = new Error('Empleado no encontrado en tu organización');
          e.statusCode = 404;
          throw e;
        }

        const r = await client.query(
          `INSERT INTO absences (org_id, user_id, kind, start_day, end_day, note, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, to_char(start_day, 'YYYY-MM-DD') AS start_day,
                     to_char(end_day, 'YYYY-MM-DD') AS end_day, kind`,
          [orgId, req.body.userId, req.body.kind, req.body.startDay, req.body.endDay,
           req.body.note, req.currentUser.id]
        );

        await audit(client, {
          orgId,
          actorUserId: req.currentUser.id,
          targetUserId: req.body.userId,
          action: 'absence_add',
          entity: 'absence',
          entityId: r.rows[0].id,
          newValue: { ...r.rows[0], note: req.body.note },
          reason: `Alta de ausencia (${req.body.kind})`,
        });
        return r.rows[0];
      });

      res.status(201).json({ ok: true, absence: created });
    } catch (err) {
      next(err);
    }
  }
);

calendarRouter.delete('/absences/:id', requireRole('admin', 'superadmin'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID no válido' });

    await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT org_id, user_id, kind, to_char(start_day, 'YYYY-MM-DD') AS start_day,
                to_char(end_day, 'YYYY-MM-DD') AS end_day
           FROM absences WHERE id = $1`,
        [id]
      );
      const a = rows[0];
      if (!a) {
        const e = new Error('Ausencia no encontrada');
        e.statusCode = 404;
        throw e;
      }
      if (req.currentUser.role === 'admin' && a.org_id !== req.currentUser.org_id) {
        const e = new Error('No puedes tocar ausencias de otra organización');
        e.statusCode = 403;
        throw e;
      }
      await client.query('DELETE FROM absences WHERE id = $1', [id]);
      await audit(client, {
        orgId: a.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: a.user_id,
        action: 'absence_remove',
        entity: 'absence',
        entityId: id,
        oldValue: a,
        reason: 'Baja de ausencia',
      });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
