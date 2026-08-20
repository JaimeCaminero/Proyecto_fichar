import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { validate, passwordSchema, emailSchema } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import {
  loginLimiter,
  loginIpLimiter,
  sensitiveLimiter,
  forgotPasswordIpLimiter,
  forgotPasswordLimiter,
} from '../middleware/rateLimit.js';
import { csrfTokenHandler } from '../middleware/csrf.js';
import { generateToken, sha256 } from '../utils/crypto.js';
import { audit } from '../services/audit.js';
import { sendPasswordResetEmail } from '../services/email.js';
import { config } from '../config.js';

const BCRYPT_COST = 12; // >= 10 exigido

export const authRouter = Router();

authRouter.get('/csrf-token', csrfTokenHandler);

// ---------- Login ----------
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

authRouter.post('/login', loginIpLimiter, loginLimiter, validate(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const { rows } = await query(
      `SELECT u.id, u.password_hash, u.status, o.status AS org_status
         FROM users u
         LEFT JOIN organizations o ON o.id = u.org_id
        WHERE u.email = $1`,
      [email]
    );
    const user = rows[0];

    // Mismo mensaje para no revelar si el email existe
    const invalid = () => res.status(401).json({ error: 'Credenciales incorrectas' });

    if (!user || !user.password_hash) return invalid();
    if (user.status !== 'active') return invalid();

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return invalid();

    // La credencial es correcta, así que aquí sí conviene explicar el motivo: no
    // se está revelando nada que quien la conoce no supiera ya.
    if (user.org_status === 'suspended') {
      return res.status(403).json({
        error:
          'El acceso de tu organización está suspendido. Los registros de jornada se ' +
          'conservan íntegros; ponte en contacto con la administración de la plataforma.',
      });
    }

    // Rotación del ID de sesión al autenticar (anti fijación de sesión)
    const csrfToken = req.session.csrfToken;
    await new Promise((resolve, reject) =>
      req.session.regenerate((err) => (err ? reject(err) : resolve()))
    );
    req.session.userId = user.id;
    req.session.csrfToken = csrfToken;

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Logout ----------
authRouter.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true });
  });
});

// ---------- Usuario actual ----------
authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const u = req.currentUser;

    // Datos y ajustes de su organización: el frontend los necesita para saber si
    // puede ofrecer el alta manual de jornada y con qué horario de comida.
    let org = null;
    if (u.org_id) {
      const { rows } = await query(
        `SELECT o.id, o.name, o.self_entry_enabled, o.auto_close_enabled,
                to_char(o.lunch_start, 'HH24:MI') AS lunch_start,
                to_char(o.lunch_end,   'HH24:MI') AS lunch_end,
                -- El tope de la persona manda sobre el de su organización.
                COALESCE(u.max_shift_hours, o.max_shift_hours) AS max_shift_hours
           FROM organizations o
           JOIN users u ON u.id = $2
          WHERE o.id = $1`,
        [u.org_id, u.id]
      );
      const o = rows[0];
      if (o) {
        org = {
          id: o.id,
          name: o.name,
          selfEntryEnabled: o.self_entry_enabled,
          lunchStart: o.lunch_start,
          lunchEnd: o.lunch_end,
          // Tope de seguridad de un tramo abierto, para que la interfaz pueda
          // avisar de a qué hora se cerraría la jornada si nadie ficha la salida.
          autoCloseEnabled: o.auto_close_enabled,
          maxShiftHours: Number(o.max_shift_hours),
        };
      }
    }

    res.json({
      id: u.id,
      orgId: u.org_id,
      email: u.email,
      fullName: u.full_name,
      role: u.role,
      contractType: u.contract_type,
      weeklyHours: Number(u.weekly_hours),
      // El frontend necesita saberlo para no llamar «extraordinarias» a lo que
      // en un contrato parcial son complementarias.
      partTime: Boolean(u.part_time),
      complementaryPct:
        u.complementary_pct === null || u.complementary_pct === undefined
          ? null
          : Number(u.complementary_pct),
      org,
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Aceptar invitación / definir contraseña ----------
const setPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});

authRouter.post(
  '/set-password',
  sensitiveLimiter,
  validate(setPasswordSchema),
  async (req, res, next) => {
    try {
      const { token, password } = req.body;
      const tokenHash = sha256(token);

      await withTransaction(async (client) => {
        const { rows } = await client.query(
          `SELECT t.id AS token_id, t.user_id
           FROM invite_tokens t
           JOIN users u ON u.id = t.user_id
           WHERE t.token_hash = $1
             AND t.used_at IS NULL
             AND t.expires_at > NOW()
             AND u.status = 'invited'
           FOR UPDATE`,
          [tokenHash]
        );
        const invite = rows[0];
        if (!invite) {
          const err = new Error('El enlace de invitación no es válido o ha caducado');
          err.statusCode = 400;
          throw err;
        }

        const hash = await bcrypt.hash(password, BCRYPT_COST);
        const updated = await client.query(
          `UPDATE users SET password_hash = $1, status = 'active', updated_at = NOW()
           WHERE id = $2 RETURNING org_id, email`,
          [hash, invite.user_id]
        );
        await client.query('UPDATE invite_tokens SET used_at = NOW() WHERE id = $1', [
          invite.token_id,
        ]);
        // Invalida cualquier otra invitación pendiente del usuario
        await client.query(
          'UPDATE invite_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
          [invite.user_id]
        );

        await audit(client, {
          orgId: updated.rows[0]?.org_id ?? null,
          actorUserId: invite.user_id,
          targetUserId: invite.user_id,
          action: 'user_activate',
          entity: 'user',
          entityId: invite.user_id,
          newValue: { email: updated.rows[0]?.email },
          reason: 'Activación de cuenta mediante invitación',
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Solicitar restablecimiento de contraseña ----------
// Responde SIEMPRE 200, exista el email o no: revelar si una cuenta existe
// permitiría enumerar la plantilla de una empresa desde fuera.
const forgotSchema = z.object({ email: emailSchema });

authRouter.post(
  '/forgot-password',
  forgotPasswordIpLimiter,
  forgotPasswordLimiter,
  validate(forgotSchema),
  async (req, res, next) => {
    try {
      const { email } = req.body;
      const { rows } = await query(
        `SELECT id, email, status FROM users WHERE email = $1`,
        [email]
      );
      const user = rows[0];

      // Solo cuentas ya activas: las invitadas se recuperan reenviando la invitación.
      if (user && user.status === 'active') {
        const { token } = await issuePasswordReset(user.id, null);
        await sendPasswordResetEmail({
          to: user.email,
          resetUrl: `${config.appBaseUrl}/restablecer?token=${token}`,
        });
      }

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Emite un token de restablecimiento e invalida los anteriores del usuario.
 * Devuelve el token en claro (solo viaja en el correo; en BD queda hasheado).
 */
export async function issuePasswordReset(userId, issuedBy, client = null) {
  const run = async (c) => {
    await c.query(
      'UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [userId]
    );
    const token = generateToken();
    await c.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at, issued_by)
       VALUES ($1, $2, NOW() + INTERVAL '2 hours', $3)`,
      [userId, sha256(token), issuedBy]
    );
    return { token };
  };
  return client ? run(client) : withTransaction(run);
}

// ---------- Fijar contraseña nueva con el token de restablecimiento ----------
const resetSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});

authRouter.post(
  '/reset-password',
  sensitiveLimiter,
  validate(resetSchema),
  async (req, res, next) => {
    try {
      const { token, password } = req.body;
      const tokenHash = sha256(token);

      await withTransaction(async (client) => {
        const { rows } = await client.query(
          `SELECT r.id AS reset_id, r.user_id, u.org_id, u.email
             FROM password_resets r
             JOIN users u ON u.id = r.user_id
            WHERE r.token_hash = $1
              AND r.used_at IS NULL
              AND r.expires_at > NOW()
              AND u.status = 'active'
            FOR UPDATE OF r`,
          [tokenHash]
        );
        const reset = rows[0];
        if (!reset) {
          const err = new Error('El enlace de restablecimiento no es válido o ha caducado');
          err.statusCode = 400;
          throw err;
        }

        const hash = await bcrypt.hash(password, BCRYPT_COST);
        await client.query(
          'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
          [hash, reset.user_id]
        );
        await client.query('UPDATE password_resets SET used_at = NOW() WHERE id = $1', [
          reset.reset_id,
        ]);
        await client.query(
          'UPDATE password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
          [reset.user_id]
        );
        // Cerrar las sesiones abiertas: si alguien más tenía acceso, lo pierde aquí.
        await client.query(`DELETE FROM "session" WHERE (sess->>'userId')::bigint = $1`, [
          reset.user_id,
        ]);

        await audit(client, {
          orgId: reset.org_id,
          actorUserId: reset.user_id,
          targetUserId: reset.user_id,
          action: 'password_reset',
          entity: 'user',
          entityId: reset.user_id,
          reason: 'Restablecimiento de contraseña mediante enlace de un solo uso',
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Cambio de contraseña (usuario autenticado) ----------
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

authRouter.post(
  '/change-password',
  requireAuth,
  sensitiveLimiter,
  validate(changePasswordSchema),
  async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [
        req.currentUser.id,
      ]);
      const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
      if (!ok) {
        return res.status(400).json({ error: 'La contraseña actual no es correcta' });
      }
      const hash = await bcrypt.hash(newPassword, BCRYPT_COST);
      await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
        hash,
        req.currentUser.id,
      ]);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);
