import { generateToken, safeEqual } from '../utils/crypto.js';

/**
 * Protección CSRF (patrón token por sesión + cabecera personalizada).
 * Las cookies de sesión son SameSite=Strict, pero esto añade defensa en profundidad:
 * toda mutación (POST/PUT/PATCH/DELETE) debe enviar la cabecera X-CSRF-Token
 * con el token emitido por GET /api/csrf-token.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const sessionToken = req.session?.csrfToken;
  const headerToken = req.get('X-CSRF-Token');

  if (!sessionToken || !headerToken || !safeEqual(sessionToken, headerToken)) {
    return res.status(403).json({ error: 'Token CSRF inválido o ausente' });
  }
  next();
}

/** Emite (o reutiliza) el token CSRF de la sesión. */
export function csrfTokenHandler(req, res) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = generateToken();
  }
  res.json({ csrfToken: req.session.csrfToken });
}
