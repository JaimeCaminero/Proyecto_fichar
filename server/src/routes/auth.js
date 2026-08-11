import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { validate, passwordSchema, emailSchema } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { loginLimiter, sensitiveLimiter } from '../middleware/rateLimit.js';
import { csrfTokenHandler } from '../middleware/csrf.js';
import { sha256 } from '../utils/crypto.js';
import { audit } from '../services/audit.js';

const BCRYPT_COST = 12; // >= 10 exigido

export const authRouter = Router();

authRouter.get('/csrf-token', csrfTokenHandler);

// ---------- Login ----------
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

authRouter.post('/login', loginLimiter, validate(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const { rows } = await query(
      'SELECT id, password_hash, status FROM users WHERE email = $1',
      [email]
    );
    const user = rows[0];

    // Mismo mensaje para no revelar si el email existe
    const invalid = () => res.status(401).json({ error: 'Credenciales incorrectas' });

    if (!user || !user.password_hash) return invalid();
    if (user.status !== 'active') return invalid();

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return invalid();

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
authRouter.get('/me', requireAuth, (req, res) => {
  const u = req.currentUser;
  res.json({
    id: u.id,
    orgId: u.org_id,
    email: u.email,
    fullName: u.full_name,
    role: u.role,
    contractType: u.contract_type,
    weeklyHours: Number(u.weekly_hours),
  });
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
