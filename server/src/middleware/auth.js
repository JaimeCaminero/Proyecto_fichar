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
      `SELECT u.id, u.org_id, u.email, u.full_name, u.nif_nie, u.contract_type,
              u.weekly_hours, u.role, u.status, u.part_time, u.complementary_pct,
              o.status AS org_status
         FROM users u
         LEFT JOIN organizations o ON o.id = u.org_id
        WHERE u.id = $1`,
      [req.session.userId]
    );
    const user = rows[0] || null;
    // Baja o supresión de la cuenta, u organización suspendida: la sesión que
    // hubiera abierta deja de valer en la siguiente petición, sin esperar a que
    // caduque.
    if (user && (user.status === 'disabled' || user.status === 'deleted' || user.org_status === 'suspended')) {
      req.session.destroy(() => {});
      req.currentUser = null;
      req.blockedReason = user.org_status === 'suspended' ? 'org_suspended' : 'account';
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
    // Se distingue el caso de la organización suspendida: si no, la persona ve un
    // «no autenticado» y vuelve a intentar entrar sin entender qué pasa.
    if (req.blockedReason === 'org_suspended') {
      return res.status(403).json({
        error:
          'El acceso de tu organización está suspendido. Los registros se conservan; ' +
          'ponte en contacto con la administración de la plataforma.',
      });
    }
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

/**
 * Acceso de SOLO LECTURA al registro de la plantilla: administración y
 * representantes legales de los trabajadores (art. 34.9 ET).
 *
 * El representante no gestiona nada: no ficha por nadie, no subsana y no da de
 * alta ni de baja. Solo consulta, y su organización puede retirarle ese acceso si
 * el convenio lo limita.
 *
 * Toda consulta suya queda además registrada en la auditoría por las rutas que lo
 * usan: son datos personales de terceros y su acceso tiene que ser trazable.
 */
export async function requireStaffRead(req, res, next) {
  if (!req.currentUser) {
    return res.status(401).json({ error: 'No autenticado' });
  }
  const { role, org_id: orgId } = req.currentUser;

  if (role === 'admin' || role === 'superadmin') return next();

  if (role === 'worker_rep') {
    try {
      const { rows } = await query(
        'SELECT worker_rep_access FROM organizations WHERE id = $1',
        [orgId]
      );
      if (!rows[0]?.worker_rep_access) {
        return res.status(403).json({
          error:
            'Tu organización ha limitado el acceso de la representación legal al registro. ' +
            'Consúltalo con la administración.',
        });
      }
      req.isWorkerRep = true;
      return next();
    } catch (err) {
      return next(err);
    }
  }

  return res.status(403).json({ error: 'Permisos insuficientes' });
}
