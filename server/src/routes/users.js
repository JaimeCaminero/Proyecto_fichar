import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate, emailSchema, nifRegex } from '../middleware/validate.js';
import { generateToken, sha256 } from '../utils/crypto.js';
import { sendInviteEmail } from '../services/email.js';
import { audit } from '../services/audit.js';
import { config } from '../config.js';

export const usersRouter = Router();

usersRouter.use(requireAuth, requireRole('admin', 'superadmin'));

/** El admin solo opera sobre su organización; el superadmin debe indicar orgId. */
function resolveOrgId(req, provided) {
  if (req.currentUser.role === 'superadmin') return provided ?? null;
  return req.currentUser.org_id;
}

const employeeSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(2).max(150),
  nifNie: z.string().trim().toUpperCase().regex(nifRegex, 'NIF/NIE no válido'),
  contractType: z.string().trim().min(2).max(100).default('Tiempo completo'),
  weeklyHours: z.coerce.number().min(1).max(60).default(40),
  orgId: z.coerce.number().int().positive().optional(), // solo superadmin
});

async function createInvite(client, userId) {
  const token = generateToken();
  await client.query(
    `INSERT INTO invite_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '72 hours')`,
    [userId, sha256(token)]
  );
  return `${config.appBaseUrl}/set-password?token=${token}`;
}

// ---------- Listar usuarios de la organización ----------
usersRouter.get('/', async (req, res, next) => {
  try {
    const orgId = resolveOrgId(req, req.query.orgId ? Number(req.query.orgId) : null);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const { rows } = await query(
      `SELECT id, email, full_name, nif_nie, contract_type, weekly_hours, role, status, created_at
       FROM users WHERE org_id = $1 ORDER BY created_at DESC`,
      [orgId]
    );
    res.json({
      users: rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        nifNie: r.nif_nie,
        contractType: r.contract_type,
        weeklyHours: Number(r.weekly_hours),
        role: r.role,
        status: r.status,
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Alta de empleado (con invitación por email) ----------
usersRouter.post('/', validate(employeeSchema), async (req, res, next) => {
  try {
    const { email, fullName, nifNie, contractType, weeklyHours } = req.body;
    const orgId = resolveOrgId(req, req.body.orgId);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    if (req.currentUser.role === 'admin' && orgId !== req.currentUser.org_id) {
      return res.status(403).json({ error: 'No puedes crear usuarios en otra organización' });
    }

    const { userId, orgName, inviteUrl } = await withTransaction(async (client) => {
      const orgRes = await client.query('SELECT name FROM organizations WHERE id = $1', [orgId]);
      if (orgRes.rowCount === 0) {
        const err = new Error('Organización no encontrada');
        err.statusCode = 404;
        throw err;
      }

      const userRes = await client.query(
        `INSERT INTO users (org_id, email, full_name, nif_nie, contract_type, weekly_hours, role, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'employee', 'invited') RETURNING id`,
        [orgId, email, fullName, nifNie, contractType, weeklyHours]
      );
      const uid = userRes.rows[0].id;
      const url = await createInvite(client, uid);

      await audit(client, {
        orgId,
        actorUserId: req.currentUser.id,
        targetUserId: uid,
        action: 'user_create',
        entity: 'user',
        entityId: uid,
        newValue: { email, fullName, nifNie, contractType, weeklyHours, role: 'employee' },
        reason: 'Alta de empleado',
      });

      return { userId: uid, orgName: orgRes.rows[0].name, inviteUrl: url };
    });

    await sendInviteEmail({ to: email, orgName, inviteUrl });
    res.status(201).json({ ok: true, userId });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe un usuario con ese email' });
    }
    next(err);
  }
});

// ---------- Actualizar datos de empleado ----------
const updateSchema = employeeSchema.partial().omit({ email: true, orgId: true });

usersRouter.put('/:id', validate(updateSchema), async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'ID no válido' });

    await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [targetId]);
      const target = rows[0];
      if (!target) {
        const err = new Error('Usuario no encontrado');
        err.statusCode = 404;
        throw err;
      }
      if (req.currentUser.role === 'admin' && target.org_id !== req.currentUser.org_id) {
        const err = new Error('No puedes modificar usuarios de otra organización');
        err.statusCode = 403;
        throw err;
      }

      const fields = {
        full_name: req.body.fullName ?? target.full_name,
        nif_nie: req.body.nifNie ?? target.nif_nie,
        contract_type: req.body.contractType ?? target.contract_type,
        weekly_hours: req.body.weeklyHours ?? target.weekly_hours,
      };
      await client.query(
        `UPDATE users SET full_name=$1, nif_nie=$2, contract_type=$3, weekly_hours=$4, updated_at=NOW()
         WHERE id=$5`,
        [fields.full_name, fields.nif_nie, fields.contract_type, fields.weekly_hours, targetId]
      );

      await audit(client, {
        orgId: target.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: targetId,
        action: 'user_update',
        entity: 'user',
        entityId: targetId,
        oldValue: {
          fullName: target.full_name,
          nifNie: target.nif_nie,
          contractType: target.contract_type,
          weeklyHours: Number(target.weekly_hours),
        },
        newValue: {
          fullName: fields.full_name,
          nifNie: fields.nif_nie,
          contractType: fields.contract_type,
          weeklyHours: Number(fields.weekly_hours),
        },
        reason: 'Actualización de datos del empleado',
      });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Deshabilitar empleado ----------
usersRouter.post('/:id/disable', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'ID no válido' });
    if (targetId === req.currentUser.id) {
      return res.status(400).json({ error: 'No puedes deshabilitarte a ti mismo' });
    }

    await withTransaction(async (client) => {
      const { rows } = await client.query('SELECT org_id, status FROM users WHERE id = $1 FOR UPDATE', [targetId]);
      const target = rows[0];
      if (!target) {
        const err = new Error('Usuario no encontrado');
        err.statusCode = 404;
        throw err;
      }
      if (req.currentUser.role === 'admin' && target.org_id !== req.currentUser.org_id) {
        const err = new Error('No puedes deshabilitar usuarios de otra organización');
        err.statusCode = 403;
        throw err;
      }
      await client.query(`UPDATE users SET status='disabled', updated_at=NOW() WHERE id=$1`, [targetId]);
      // Cerrar todas sus sesiones activas
      await client.query(`DELETE FROM "session" WHERE (sess->>'userId')::bigint = $1`, [targetId]);

      await audit(client, {
        orgId: target.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: targetId,
        action: 'user_disable',
        entity: 'user',
        entityId: targetId,
        oldValue: { status: target.status },
        newValue: { status: 'disabled' },
        reason: 'Baja de empleado',
      });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Reenviar invitación ----------
usersRouter.post('/:id/resend-invite', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'ID no válido' });

    const { email, orgName, inviteUrl } = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT u.email, u.status, u.org_id, o.name AS org_name
         FROM users u JOIN organizations o ON o.id = u.org_id
         WHERE u.id = $1 FOR UPDATE OF u`,
        [targetId]
      );
      const target = rows[0];
      if (!target) {
        const err = new Error('Usuario no encontrado');
        err.statusCode = 404;
        throw err;
      }
      if (req.currentUser.role === 'admin' && target.org_id !== req.currentUser.org_id) {
        const err = new Error('No puedes gestionar usuarios de otra organización');
        err.statusCode = 403;
        throw err;
      }
      if (target.status !== 'invited') {
        const err = new Error('El usuario ya está activo');
        err.statusCode = 400;
        throw err;
      }
      // Invalidar invitaciones anteriores
      await client.query(
        'UPDATE invite_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [targetId]
      );
      const url = await createInvite(client, targetId);

      await audit(client, {
        orgId: target.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: targetId,
        action: 'invite_resend',
        entity: 'user',
        entityId: targetId,
        reason: 'Reenvío de invitación',
      });

      return { email: target.email, orgName: target.org_name, inviteUrl: url };
    });

    await sendInviteEmail({ to: email, orgName, inviteUrl });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
