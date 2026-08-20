import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate, emailSchema, cifSchema, nifNieSchema } from '../middleware/validate.js';
import { generateToken, sha256 } from '../utils/crypto.js';
import { sendInviteEmail } from '../services/email.js';
import { audit } from '../services/audit.js';
import { config } from '../config.js';

export const orgsRouter = Router();

orgsRouter.use(requireAuth);

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora con formato HH:MM');

const orgSchema = z.object({
  name: z.string().trim().min(2).max(150),
  legalName: z.string().trim().min(2).max(200),
  cif: cifSchema,
  ccc: z.string().trim().max(30).optional().default(''),
  selfEntryEnabled: z.coerce.boolean().optional(),
  lunchStart: timeSchema.optional(),
  lunchEnd: timeSchema.optional(),
  autoCloseEnabled: z.coerce.boolean().optional(),
  // Tope de seguridad de un tramo abierto, NO la jornada contratada.
  maxShiftHours: z.coerce.number().min(1).max(24).optional(),
});

const ORG_SELECT = `id, name, legal_name, cif, ccc, self_entry_enabled,
                    to_char(lunch_start, 'HH24:MI') AS lunch_start,
                    to_char(lunch_end,   'HH24:MI') AS lunch_end,
                    auto_close_enabled, max_shift_hours, created_at,
                    status, suspended_at, suspended_reason`;

function toOrgDto(r) {
  return {
    id: r.id,
    name: r.name,
    legalName: r.legal_name,
    cif: r.cif,
    ccc: r.ccc,
    selfEntryEnabled: r.self_entry_enabled,
    lunchStart: r.lunch_start,
    lunchEnd: r.lunch_end,
    autoCloseEnabled: r.auto_close_enabled,
    maxShiftHours: Number(r.max_shift_hours),
    userCount: r.user_count !== undefined ? Number(r.user_count) : undefined,
    status: r.status,
    suspendedAt: r.suspended_at,
    suspendedReason: r.suspended_reason,
    createdAt: r.created_at,
  };
}

// ---------- Mi organización (administrador de organización) ----------
// El administrador gestiona su empresa: sus datos encabezan cada informe que
// entrega a la Inspección, así que tiene que poder corregirlos sin depender del
// superadministrador de la plataforma.
orgsRouter.get('/mine', requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT ${ORG_SELECT},
              (SELECT COUNT(*) FROM users u WHERE u.org_id = o.id AND u.status NOT IN ('disabled', 'deleted')) AS user_count
         FROM organizations o WHERE id = $1`,
      [req.currentUser.org_id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Organización no encontrada' });
    res.json({ organization: toOrgDto(rows[0]) });
  } catch (err) {
    next(err);
  }
});

/** Aplica los cambios de una organización y los deja en la auditoría. */
async function updateOrganization(client, { orgId, body, actorUserId, reason }) {
  const { rows } = await client.query(
    `SELECT ${ORG_SELECT} FROM organizations WHERE id = $1 FOR UPDATE`,
    [orgId]
  );
  const before = rows[0];
  if (!before) {
    const err = new Error('Organización no encontrada');
    err.statusCode = 404;
    throw err;
  }

  // Los ajustes son opcionales: si no vienen en la petición se conservan.
  const next = {
    name: body.name,
    legalName: body.legalName,
    cif: body.cif,
    ccc: body.ccc ?? '',
    selfEntryEnabled: body.selfEntryEnabled ?? before.self_entry_enabled,
    lunchStart: body.lunchStart ?? before.lunch_start,
    lunchEnd: body.lunchEnd ?? before.lunch_end,
    autoCloseEnabled: body.autoCloseEnabled ?? before.auto_close_enabled,
    maxShiftHours: body.maxShiftHours ?? Number(before.max_shift_hours),
  };

  if (next.lunchEnd <= next.lunchStart) {
    const err = new Error('El fin de la pausa de comida debe ser posterior a su inicio');
    err.statusCode = 400;
    throw err;
  }

  await client.query(
    `UPDATE organizations
        SET name=$1, legal_name=$2, cif=$3, ccc=$4,
            self_entry_enabled=$5, lunch_start=$6, lunch_end=$7,
            auto_close_enabled=$8, max_shift_hours=$9, updated_at=NOW()
      WHERE id=$10`,
    [
      next.name, next.legalName, next.cif, next.ccc,
      next.selfEntryEnabled, next.lunchStart, next.lunchEnd,
      next.autoCloseEnabled, next.maxShiftHours, orgId,
    ]
  );

  await audit(client, {
    orgId,
    actorUserId,
    action: 'org_update',
    entity: 'organization',
    entityId: orgId,
    oldValue: {
      name: before.name,
      legalName: before.legal_name,
      cif: before.cif,
      ccc: before.ccc,
      selfEntryEnabled: before.self_entry_enabled,
      lunchStart: before.lunch_start,
      lunchEnd: before.lunch_end,
      autoCloseEnabled: before.auto_close_enabled,
      maxShiftHours: Number(before.max_shift_hours),
    },
    newValue: next,
    reason,
  });
}

// ---------- Editar mi organización (administrador de organización) ----------
orgsRouter.put('/mine', requireRole('admin'), validate(orgSchema), async (req, res, next) => {
  try {
    await withTransaction((client) =>
      updateOrganization(client, {
        orgId: req.currentUser.org_id,
        body: req.body,
        actorUserId: req.currentUser.id,
        reason: 'Actualización de datos y ajustes de la organización por su administración',
      })
    );
    res.json({ ok: true });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe otra organización con ese CIF' });
    }
    next(err);
  }
});

// A partir de aquí, solo el superadmin de la plataforma
orgsRouter.use(requireRole('superadmin'));

// ---------- Listar organizaciones ----------
orgsRouter.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT ${ORG_SELECT},
              (SELECT COUNT(*) FROM users u WHERE u.org_id = o.id AND u.status NOT IN ('disabled', 'deleted')) AS user_count
       FROM organizations o
       ORDER BY o.created_at DESC`
    );
    res.json({ organizations: rows.map(toOrgDto) });
  } catch (err) {
    next(err);
  }
});

// ---------- Crear organización (+ invitación a su administrador) ----------
const createOrgSchema = orgSchema.extend({
  adminEmail: emailSchema,
  adminName: z.string().trim().min(2).max(150),
  // El NIF del administrador puede quedar en blanco al crear la organización
  // (a veces no se tiene todavía), pero si se indica tiene que ser correcto.
  adminNif: z.union([nifNieSchema, z.literal('')]).optional().default(''),
});

orgsRouter.post('/', validate(createOrgSchema), async (req, res, next) => {
  try {
    const { name, legalName, cif, ccc, adminEmail, adminName, adminNif } = req.body;

    const result = await withTransaction(async (client) => {
      const orgRes = await client.query(
        `INSERT INTO organizations (name, legal_name, cif, ccc)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [name, legalName, cif, ccc]
      );
      const orgId = orgRes.rows[0].id;

      const userRes = await client.query(
        `INSERT INTO users (org_id, email, full_name, nif_nie, role, status)
         VALUES ($1, $2, $3, $4, 'admin', 'invited') RETURNING id`,
        [orgId, adminEmail, adminName, adminNif]
      );
      const adminId = userRes.rows[0].id;

      const token = generateToken();
      await client.query(
        `INSERT INTO invite_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '72 hours')`,
        [adminId, sha256(token)]
      );

      await audit(client, {
        orgId,
        actorUserId: req.currentUser.id,
        targetUserId: adminId,
        action: 'org_create',
        entity: 'organization',
        entityId: orgId,
        newValue: { name, legalName, cif, adminEmail },
        reason: 'Alta de organización',
      });

      return { orgId, adminId, token };
    });

    const inviteUrl = `${config.appBaseUrl}/set-password?token=${result.token}`;
    const mail = await sendInviteEmail({ to: adminEmail, orgName: name, inviteUrl });

    res.status(201).json({
      ok: true,
      organizationId: result.orgId,
      emailSent: mail.sent,
      emailMode: mail.dev ? 'dev-log' : 'smtp',
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe una organización con ese CIF o un usuario con ese email' });
    }
    next(err);
  }
});

// ---------- Editar organización ----------
// Los datos de empresa salen impresos en cada informe para Inspección, así que
// tienen que poder corregirse (un CIF mal teclado invalida el documento). Todo
// cambio queda en la auditoría con el valor anterior y el nuevo.
orgsRouter.put('/:id', validate(orgSchema), async (req, res, next) => {
  try {
    const orgId = Number(req.params.id);
    if (!Number.isInteger(orgId)) return res.status(400).json({ error: 'ID no válido' });

    await withTransaction((client) =>
      updateOrganization(client, {
        orgId,
        body: req.body,
        actorUserId: req.currentUser.id,
        reason: 'Actualización de datos de la organización',
      })
    );

    res.json({ ok: true });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe otra organización con ese CIF' });
    }
    next(err);
  }
});

// ---------- Suspender / reactivar una organización ----------
// «Bloquear el acceso, conservar los registros». Cuando un cliente deja de usar
// la plataforma, sus trabajadores tienen derecho a que su registro de jornada
// siga existiendo —y la empresa sigue obligada a conservarlo cuatro años—, así
// que suspender NUNCA borra nada: corta la entrada y deja el archivo intacto.
const suspendSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'Explica el motivo de la suspensión (mínimo 10 caracteres)')
    .max(500),
});

orgsRouter.post('/:id/suspend', validate(suspendSchema), async (req, res, next) => {
  try {
    const orgId = Number(req.params.id);
    if (!Number.isInteger(orgId)) return res.status(400).json({ error: 'ID no válido' });

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT id, name, status FROM organizations WHERE id = $1 FOR UPDATE',
        [orgId]
      );
      const org = rows[0];
      if (!org) return { error: 404, message: 'Organización no encontrada' };
      if (org.status === 'suspended') {
        return { error: 400, message: 'Esa organización ya está suspendida' };
      }

      await client.query(
        `UPDATE organizations
            SET status = 'suspended', suspended_at = NOW(), suspended_reason = $2,
                updated_at = NOW()
          WHERE id = $1`,
        [orgId, req.body.reason]
      );

      // Se cierran las sesiones abiertas en el momento de suspender: si no, quien
      // ya estuviera dentro seguiría fichando hasta que su cookie caducara.
      const { rowCount } = await client.query(
        `DELETE FROM "session"
          WHERE (sess->>'userId')::bigint IN (SELECT id FROM users WHERE org_id = $1)`,
        [orgId]
      );

      await audit(client, {
        orgId,
        actorUserId: req.currentUser.id,
        action: 'org_suspend',
        entity: 'organizations',
        entityId: orgId,
        oldValue: { status: 'active' },
        newValue: { status: 'suspended', sessionsRevoked: rowCount },
        reason: req.body.reason,
      });

      return { sessionsRevoked: rowCount, name: org.name };
    });

    if (result.error) return res.status(result.error).json({ error: result.message });
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

orgsRouter.post('/:id/activate', async (req, res, next) => {
  try {
    const orgId = Number(req.params.id);
    if (!Number.isInteger(orgId)) return res.status(400).json({ error: 'ID no válido' });

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT id, status, suspended_reason FROM organizations WHERE id = $1 FOR UPDATE',
        [orgId]
      );
      const org = rows[0];
      if (!org) return { error: 404, message: 'Organización no encontrada' };
      if (org.status === 'active') {
        return { error: 400, message: 'Esa organización ya está activa' };
      }

      await client.query(
        `UPDATE organizations
            SET status = 'active', suspended_at = NULL, suspended_reason = NULL,
                updated_at = NOW()
          WHERE id = $1`,
        [orgId]
      );

      await audit(client, {
        orgId,
        actorUserId: req.currentUser.id,
        action: 'org_activate',
        entity: 'organizations',
        entityId: orgId,
        oldValue: { status: 'suspended', reason: org.suspended_reason },
        newValue: { status: 'active' },
        reason: 'Reactivación del acceso de la organización',
      });

      return {};
    });

    if (result.error) return res.status(result.error).json({ error: result.message });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
