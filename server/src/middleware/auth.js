/**
 * Autenticación por sesión y control de acceso por rol (RBAC).
 */
import { query } from '../db/pool.js';

/** Carga el usuario de la sesión en req.currentUser (si existe). */
export async function attachUser(req, res, next) {
  try {
    if (!req.session?.userId) {
      req.currentUser = null;
      return next();
    }
    const { rows } = await query(
      `SELECT id, org_id, email, full_name, nif_nie, contract_type, weekly_hours, role, status
       FROM users WHERE id = $1`,
      [req.session.userId]
    );
    const user = rows[0] || null;
    // Si el usuario fue deshabilitado, invalidar sesión
    if (user && user.status === 'disabled') {
      req.session.destroy(() => {});
      req.currentUser = null;
      return next();
    }
    req.currentUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!req.currentUser) {
    return res.status(401).json({ error: 'No autenticado' });
  }
  if (req.currentUser.status !== 'active') {
    return res.status(403).json({ error: 'Cuenta no activa' });
  }
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.currentUser) {
      return res.status(401).json({ error: 'No autenticado' });
    }
    if (!roles.includes(req.currentUser.role)) {
      return res.status(403).json({ error: 'Permisos insuficientes' });
    }
    next();
  };
}
