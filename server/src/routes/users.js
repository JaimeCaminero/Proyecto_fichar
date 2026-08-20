import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole, requireStaffRead } from '../middleware/auth.js';
import { validate, emailSchema, nifNieSchema } from '../middleware/validate.js';
import { generateToken, sha256 } from '../utils/crypto.js';
import { sendInviteEmail, sendPasswordResetEmail, verifySmtp } from '../services/email.js';
import { issuePasswordReset } from './auth.js';
import { isValidNifNie } from '../services/spanishId.js';
import { audit } from '../services/audit.js';
import { config } from '../config.js';

export const usersRouter = Router();

usersRouter.use(requireAuth);

/** El admin solo opera sobre su organización; el superadmin debe indicar orgId. */
function resolveOrgId(req, provided) {
  if (req.currentUser.role === 'superadmin') return provided ?? null;
  return req.currentUser.org_id;
}

const employeeSchema = z.object({
  email: emailSchema,
  fullName: z.string().trim().min(2).max(150),
  nifNie: nifNieSchema,
  contractType: z.string().trim().min(2).max(100).default('Tiempo completo'),
  weeklyHours: z.coerce.number().min(1).max(60).default(40),
  // Contrato a tiempo parcial: cambia la naturaleza de las horas que exceden la
  // jornada (complementarias, no extraordinarias) y obliga a entregar el resumen
  // mensual del art. 12.4.c ET.
  partTime: z.boolean().optional().default(false),
  // Tope pactado de complementarias, en % de las ordinarias. Vacío = sin pacto.
  complementaryPct: z
    .union([z.coerce.number().min(1).max(60), z.literal('')])
    .optional()
    .nullable(),
  // Tope de seguridad de un tramo abierto para ESTA persona. Vacío = el de su
  // organización. No es su jornada contratada: eso es `weeklyHours`.
  maxShiftHours: z.union([z.coerce.number().min(1).max(24), z.literal('')]).optional().nullable(),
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
// De LECTURA también para la representación legal de los trabajadores: necesita la
// plantilla para poder revisar el registro (art. 34.9 ET). Todo lo que viene
// después de esta ruta queda tras el `requireRole` de administración.
usersRouter.get('/', requireStaffRead, async (req, res, next) => {
  try {
    const orgId = resolveOrgId(req, req.query.orgId ? Number(req.query.orgId) : null);
    if (!orgId) return res.status(400).json({ error: 'Falta orgId' });

    const { rows } = await query(
      `SELECT id, email, full_name, nif_nie, contract_type, weekly_hours, role, status,
              max_shift_hours, part_time, complementary_pct, created_at
       FROM users WHERE org_id = $1 AND status <> 'deleted' ORDER BY created_at DESC`,
      [orgId]
    );
    res.json({
      users: rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        nifNie: r.nif_nie,
        // La validación del dígito de control se añadió después, así que puede
        // haber NIF antiguos incorrectos ya guardados. Se marcan para que la
        // administración los corrija antes de generar un informe con ellos.
        nifValid: r.nif_nie ? isValidNifNie(r.nif_nie) : null,
        contractType: r.contract_type,
        weeklyHours: Number(r.weekly_hours),
        maxShiftHours: r.max_shift_hours === null ? null : Number(r.max_shift_hours),
        partTime: r.part_time,
        complementaryPct: r.complementary_pct === null ? null : Number(r.complementary_pct),
        role: r.role,
        status: r.status,
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// A partir de aquí, solo la administración: altas, bajas, edición y contraseñas.
usersRouter.use(requireRole('admin', 'superadmin'));

// ---------- Alta de empleado (con invitación por email) ----------
usersRouter.post('/', validate(employeeSchema), async (req, res, next) => {
  try {
    const { email, fullName, nifNie, contractType, weeklyHours, partTime } = req.body;
    const complementaryPct =
      partTime && req.body.complementaryPct !== '' && req.body.complementaryPct != null
        ? Number(req.body.complementaryPct)
        : null;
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
        `INSERT INTO users (org_id, email, full_name, nif_nie, contract_type, weekly_hours,
                            part_time, complementary_pct, role, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'employee', 'invited') RETURNING id`,
        [orgId, email, fullName, nifNie, contractType, weeklyHours, partTime, complementaryPct]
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
        newValue: {
          email, fullName, nifNie, contractType, weeklyHours,
          partTime, complementaryPct, role: 'employee',
        },
        reason: 'Alta de empleado',
      });

      return { userId: uid, orgName: orgRes.rows[0].name, inviteUrl: url };
    });

    // El alta ya está confirmada en BD: si el correo falla se informa, no se rompe.
    const mail = await sendInviteEmail({ to: email, orgName, inviteUrl });
    res.status(201).json({ ok: true, userId, emailSent: mail.sent, emailMode: mail.dev ? 'dev-log' : 'smtp' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe un usuario con ese email' });
    }
    next(err);
  }
});

// ---------- Actualizar datos de empleado ----------
const updateSchema = employeeSchema
  .partial()
  .omit({ email: true, orgId: true })
  // Solo entre 'employee' y 'admin': 'superadmin' no se concede desde aquí nunca.
  .extend({ role: z.enum(['employee', 'admin']).optional() });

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
      // Un superadmin no tiene organización: sus datos no se editan por esta vía.
      if (target.role === 'superadmin') {
        const err = new Error('La cuenta de superadministración no se edita desde aquí');
        err.statusCode = 403;
        throw err;
      }
      // Nadie cambia su propio rol: evita que el único admin de una org se degrade
      // a empleado y deje la organización sin quien la gestione.
      if (req.body.role && targetId === req.currentUser.id) {
        const err = new Error('No puedes cambiar tu propio rol');
        err.statusCode = 400;
        throw err;
      }

      const fields = {
        full_name: req.body.fullName ?? target.full_name,
        nif_nie: req.body.nifNie ?? target.nif_nie,
        contract_type: req.body.contractType ?? target.contract_type,
        weekly_hours: req.body.weeklyHours ?? target.weekly_hours,
        role: req.body.role ?? target.role,
        // Cadena vacía = volver al tope de la organización.
        max_shift_hours:
          req.body.maxShiftHours === undefined
            ? target.max_shift_hours
            : req.body.maxShiftHours === '' || req.body.maxShiftHours === null
              ? null
              : req.body.maxShiftHours,
        part_time: req.body.partTime ?? target.part_time,
      };
      // El pacto de complementarias solo existe a tiempo parcial: si el contrato
      // pasa a jornada completa, el tope pactado deja de tener sentido y se borra.
      fields.complementary_pct = !fields.part_time
        ? null
        : req.body.complementaryPct === undefined
          ? target.complementary_pct
          : req.body.complementaryPct === '' || req.body.complementaryPct === null
            ? null
            : req.body.complementaryPct;

      await client.query(
        `UPDATE users SET full_name=$1, nif_nie=$2, contract_type=$3, weekly_hours=$4, role=$5,
                          max_shift_hours=$6, part_time=$7, complementary_pct=$8, updated_at=NOW()
         WHERE id=$9`,
        [fields.full_name, fields.nif_nie, fields.contract_type, fields.weekly_hours, fields.role,
         fields.max_shift_hours, fields.part_time, fields.complementary_pct, targetId]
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
          maxShiftHours: target.max_shift_hours === null ? null : Number(target.max_shift_hours),
          role: target.role,
          partTime: target.part_time,
          complementaryPct:
            target.complementary_pct === null ? null : Number(target.complementary_pct),
        },
        newValue: {
          fullName: fields.full_name,
          nifNie: fields.nif_nie,
          contractType: fields.contract_type,
          weeklyHours: Number(fields.weekly_hours),
          maxShiftHours: fields.max_shift_hours === null ? null : Number(fields.max_shift_hours),
          role: fields.role,
          partTime: fields.part_time,
          complementaryPct:
            fields.complementary_pct === null ? null : Number(fields.complementary_pct),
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

// ---------- Reactivar empleado ----------
// Una baja debe ser reversible: reincorporaciones, bajas por error, contratos
// que se retoman. Sin esto, deshabilitar a alguien era irreversible.
usersRouter.post('/:id/enable', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'ID no válido' });

    const status = await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT org_id, status, password_hash, role FROM users WHERE id = $1 FOR UPDATE',
        [targetId]
      );
      const target = rows[0];
      if (!target) {
        const err = new Error('Usuario no encontrado');
        err.statusCode = 404;
        throw err;
      }
      if (req.currentUser.role === 'admin' && target.org_id !== req.currentUser.org_id) {
        const err = new Error('No puedes reactivar usuarios de otra organización');
        err.statusCode = 403;
        throw err;
      }
      if (target.status !== 'disabled') {
        const err = new Error('El usuario no está deshabilitado');
        err.statusCode = 400;
        throw err;
      }

      // Si nunca llegó a definir contraseña, vuelve a 'invited' para que la fije.
      const newStatus = target.password_hash ? 'active' : 'invited';
      await client.query('UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2', [
        newStatus,
        targetId,
      ]);

      await audit(client, {
        orgId: target.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: targetId,
        action: 'user_enable',
        entity: 'user',
        entityId: targetId,
        oldValue: { status: 'disabled' },
        newValue: { status: newStatus },
        reason: 'Reactivación de empleado',
      });

      return newStatus;
    });

    res.json({ ok: true, status });
  } catch (err) {
    next(err);
  }
});

// ---------- Restablecer contraseña de un empleado (iniciado por el admin) ----------
// Complementa el reenvío de invitación: éste sirve para cuentas YA activas cuya
// persona ha olvidado la contraseña. El admin nunca ve ni fija la contraseña: se
// envía un enlace de un solo uso al correo de la persona.
usersRouter.post('/:id/reset-password', async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'ID no válido' });

    const { email, token } = await withTransaction(async (client) => {
      const { rows } = await client.query(
        'SELECT email, status, org_id, role FROM users WHERE id = $1 FOR UPDATE',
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
      if (target.status !== 'active') {
        const err = new Error(
          target.status === 'invited'
            ? 'La cuenta aún no está activa: usa «Reenviar invitación»'
            : 'La cuenta está deshabilitada: reactívala antes de restablecer la contraseña'
        );
        err.statusCode = 400;
        throw err;
      }

      const { token: t } = await issuePasswordReset(targetId, req.currentUser.id, client);

      await audit(client, {
        orgId: target.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: targetId,
        action: 'password_reset_issued',
        entity: 'user',
        entityId: targetId,
        reason: 'Restablecimiento de contraseña solicitado por la administración',
      });

      return { email: target.email, token: t };
    });

    const mail = await sendPasswordResetEmail({
      to: email,
      resetUrl: `${config.appBaseUrl}/restablecer?token=${token}`,
      byAdmin: true,
    });
    res.json({ ok: true, emailSent: mail.sent, emailMode: mail.dev ? 'dev-log' : 'smtp' });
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

    const mail = await sendInviteEmail({ to: email, orgName, inviteUrl });
    res.json({ ok: true, emailSent: mail.sent, emailMode: mail.dev ? 'dev-log' : 'smtp' });
  } catch (err) {
    next(err);
  }
});

// ---------- Diagnóstico del envío de correo ----------
// Permite comprobar desde el panel si el SMTP está bien configurado sin tener que
// dar de alta a un empleado real para verlo.
usersRouter.get('/email-status', async (req, res, next) => {
  try {
    res.json(await verifySmtp());
  } catch (err) {
    next(err);
  }
});

// ---------- Suprimir una cuenta ----------
// Irreversible, y deliberadamente distinta de la baja.
//
// «Eliminar» no puede significar DELETE: audit_logs referencia a users con
// ON DELETE RESTRICT y ese rastro es precisamente lo que no debe poder borrarse
// —toda cuenta nace con un asiento de auditoría, así que ninguna es físicamente
// borrable, y está bien que sea así—.
//
// Lo que sí se hace, y es lo que la persona puede exigir: se destruye la
// credencial, se revocan las sesiones, se invalidan las invitaciones pendientes y
// se libera el correo para poder reutilizarlo. El nombre y el NIF se conservan
// mientras exista registro de jornada dentro del plazo legal, porque el art. 34.9
// exige que ese registro sea atribuible a una persona identificada. Si la cuenta
// nunca fichó no hay nada que preservar, y los datos personales se van también.
const deleteUserSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'Explica el motivo de la supresión (mínimo 10 caracteres)')
    .max(500),
});

usersRouter.delete('/:id', validate(deleteUserSchema), async (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'ID no válido' });
    if (targetId === req.currentUser.id) {
      return res.status(400).json({ error: 'No puedes suprimir tu propia cuenta' });
    }

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, org_id, email, full_name, role, status
           FROM users WHERE id = $1 FOR UPDATE`,
        [targetId]
      );
      const target = rows[0];
      if (!target) return { error: 404, message: 'Usuario no encontrado' };

      if (req.currentUser.role === 'admin' && target.org_id !== req.currentUser.org_id) {
        return { error: 403, message: 'No puedes suprimir usuarios de otra organización' };
      }
      if (target.role === 'superadmin') {
        return { error: 403, message: 'La cuenta de plataforma no se suprime desde aquí' };
      }
      if (target.status === 'deleted') {
        return { error: 400, message: 'Esa cuenta ya está suprimida' };
      }
      // Primero la baja, después la supresión. Que una persona en activo pueda
      // perder el acceso de forma irreversible con un solo clic no compensa
      // ninguna comodidad; y si sigue trabajando, su registro está vivo.
      if (target.status === 'active') {
        return {
          error: 409,
          message:
            'Da de baja la cuenta antes de suprimirla. La supresión es irreversible y no ' +
            'debe poder aplicarse a alguien que sigue fichando.',
        };
      }

      // Dejar una organización sin ningún administrador la vuelve ingestionable:
      // nadie podría subsanar un fichaje ni emitir el informe de Inspección.
      if (target.role === 'admin') {
        const { rows: admins } = await client.query(
          `SELECT COUNT(*)::int AS n FROM users
            WHERE org_id = $1 AND role = 'admin' AND status IN ('invited', 'active')
              AND id <> $2`,
          [target.org_id, targetId]
        );
        if (admins[0].n === 0) {
          return {
            error: 409,
            message:
              'Es la única administración de esa organización. Nombra a otra persona ' +
              'administradora antes de suprimir esta cuenta.',
          };
        }
      }

      // ¿Tiene registro de jornada? De eso depende cuántos datos pueden irse.
      const { rows: ev } = await client.query(
        'SELECT COUNT(*)::int AS n FROM clock_events WHERE user_id = $1',
        [targetId]
      );
      const hasRecords = ev[0].n > 0;

      // Correo liberado con un dominio reservado por la RFC 2606: ninguna
      // dirección .invalid puede existir, así que nada se enviará ahí por error.
      const tombstone = `suprimida+${targetId}@cuenta.invalid`;

      if (hasRecords) {
        await client.query(
          `UPDATE users
              SET status = 'deleted', deleted_at = NOW(), deleted_email = email,
                  email = $2, password_hash = NULL, updated_at = NOW()
            WHERE id = $1`,
          [targetId, tombstone]
        );
      } else {
        await client.query(
          `UPDATE users
              SET status = 'deleted', deleted_at = NOW(), deleted_email = NULL,
                  email = $2, password_hash = NULL,
                  full_name = 'Cuenta suprimida', nif_nie = '', updated_at = NOW()
            WHERE id = $1`,
          [targetId, tombstone]
        );
      }

      // Invitaciones y enlaces de restablecimiento pendientes: si quedaran vivos,
      // la cuenta podría resucitar desde un correo antiguo.
      await client.query('DELETE FROM invite_tokens WHERE user_id = $1', [targetId]);
      await client.query('DELETE FROM password_resets WHERE user_id = $1', [targetId]);
      const { rowCount } = await client.query(
        `DELETE FROM "session" WHERE (sess->>'userId')::bigint = $1`,
        [targetId]
      );

      await audit(client, {
        orgId: target.org_id,
        actorUserId: req.currentUser.id,
        targetUserId: targetId,
        action: 'user_delete',
        entity: 'user',
        entityId: targetId,
        oldValue: {
          email: target.email,
          fullName: target.full_name,
          role: target.role,
          status: target.status,
        },
        newValue: {
          status: 'deleted',
          recordsKept: hasRecords,
          personalDataErased: !hasRecords,
          sessionsRevoked: rowCount,
        },
        reason: req.body.reason,
      });

      return {
        recordsKept: hasRecords,
        personalDataErased: !hasRecords,
        sessionsRevoked: rowCount,
      };
    });

    if (result.error) return res.status(result.error).json({ error: result.message });
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});
