import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate, emailSchema } from '../middleware/validate.js';
import { generateToken, sha256 } from '../utils/crypto.js';
import { sendInviteEmail } from '../services/email.js';
import { audit } from '../services/audit.js';
import { config } from '../config.js';

export const orgsRouter = Router();

// Solo el superadmin gestiona organizaciones
orgsRouter.use(requireAuth, requireRole('superadmin'));

const cifSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][0-9]{7}[0-9A-J]$/, 'CIF no válido (formato: letra + 7 dígitos + dígito/letra de control)');

const orgSchema = z.object({
  name: z.string().trim().min(2).max(150),
  legalName: z.string().trim().min(2).max(200),
  cif: cifSchema,
  ccc: z.string().trim().max(30).optional().default(''),
});

// ---------- Listar organizaciones ----------
orgsRouter.get('/', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT o.id, o.name, o.legal_name, o.cif, o.ccc, o.created_at,
              (SELECT COUNT(*) FROM users u WHERE u.org_id = o.id AND u.status <> 'disabled') AS user_count
       FROM organizations o
       ORDER BY o.created_at DESC`
    );
    res.json({
      organizations: rows.map((r) => ({
        id: r.id,
        name: r.name,
        legalName: r.legal_name,
        cif: r.cif,
        ccc: r.ccc,
        userCount: Number(r.user_count),
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Crear organización (+ invitación a su administrador) ----------
const createOrgSchema = orgSchema.extend({
  adminEmail: emailSchema,
  adminName: z.string().trim().min(2).max(150),
  adminNif: z.string().trim().max(20).optional().default(''),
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

    await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT id, name, legal_name, cif, ccc FROM organizations WHERE id = $1 FOR UPDATE',
        [orgId]
      );
      const before = rows[0];
      if (!before) {
        const err = new Error('Organización no encontrada');
        err.statusCode = 404;
        throw err;
      }

      const { name, legalName, cif, ccc } = req.body;
      await client.query(
        `UPDATE organizations SET name=$1, legal_name=$2, cif=$3, ccc=$4, updated_at=NOW()
         WHERE id=$5`,
        [name, legalName, cif, ccc, orgId]
      );

      await audit(client, {
        orgId,
        actorUserId: req.currentUser.id,
        action: 'org_update',
        entity: 'organization',
        entityId: orgId,
        oldValue: {
          name: before.name,
          legalName: before.legal_name,
          cif: before.cif,
          ccc: before.ccc,
        },
        newValue: { name, legalName, cif, ccc },
        reason: 'Actualización de datos de la organización',
      });
    });

    res.json({ ok: true });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe otra organización con ese CIF' });
    }
    next(err);
  }
});
