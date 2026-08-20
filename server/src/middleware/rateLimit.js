import rateLimit from 'express-rate-limit';

const json = (message) => ({
  statusCode: 429,
  message,
  headers: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: message }),
});

/**
 * Clave por IP, agrupando IPv6 por /64.
 *
 * Un mismo cliente IPv6 puede rotar la dirección dentro de su prefijo, así que
 * contar por dirección completa no limitaría nada.
 */
function ipKey(req) {
  const ip = req.ip ?? '';
  if (!ip.includes(':')) return ip;
  return `${ip.replace(/^::ffff:/, '').split(':').slice(0, 4).join(':')}::/64`;
}

/** Clave por IP + cuenta, para acotar el ataque a una cuenta concreta. */
const ipAndEmailKey = (req) =>
  `${ipKey(req)}|${String(req.body?.email ?? '').trim().toLowerCase()}`;

// Los límites de esta clase de endpoints existen para frenar el *tanteo*, no el
// uso legítimo. Contar solo las peticiones que fallan es lo que hace posible que
// una plantilla entera comparta la IP de salida de la oficina —el caso normal en
// una clínica o un taller— sin quedarse fuera a media mañana.
const onlyFailures = { skipSuccessfulRequests: true };

/**
 * Login: 10 intentos fallidos / 10 min por IP y cuenta.
 *
 * Va por IP *y* cuenta a propósito. Solo por IP, veinte personas fichando desde
 * el mismo router se bloquean entre ellas. Solo por cuenta, cualquiera puede
 * dejar a un compañero sin acceso fallando diez veces con su correo.
 */
export const loginLimiter = rateLimit({
  ...json('Demasiados intentos de inicio de sesión para esta cuenta. Inténtalo más tarde.'),
  ...onlyFailures,
  windowMs: 10 * 60 * 1000,
  limit: 10,
  keyGenerator: ipAndEmailKey,
});

/**
 * Techo por IP, mucho más holgado: corta el barrido de muchas cuentas desde un
 * mismo origen, que es lo que el límite por cuenta no puede ver.
 */
export const loginIpLimiter = rateLimit({
  ...json('Demasiados intentos de inicio de sesión desde esta conexión. Inténtalo más tarde.'),
  ...onlyFailures,
  windowMs: 10 * 60 * 1000,
  limit: 60,
  keyGenerator: ipKey,
});

/** Endpoints sensibles (invitaciones, set-password): solo cuentan los fallos. */
export const sensitiveLimiter = rateLimit({
  ...json('Demasiadas solicitudes. Inténtalo más tarde.'),
  ...onlyFailures,
  windowMs: 10 * 60 * 1000,
  limit: 30,
  keyGenerator: ipKey,
});

/**
 * Solicitud de restablecimiento de contraseña: más estricto que el resto porque
 * cada petición manda un correo a un tercero (evita usarlo para inundar buzones).
 *
 * Aquí sí cuentan las peticiones correctas: el abuso consiste precisamente en
 * hacer muchas «correctas» contra el buzón de otra persona.
 */
export const forgotPasswordLimiter = rateLimit({
  ...json('Demasiadas solicitudes de restablecimiento. Inténtalo dentro de un rato.'),
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyGenerator: ipAndEmailKey,
});

/** Y un techo por IP, para que no se use como ametralladora contra buzones ajenos. */
export const forgotPasswordIpLimiter = rateLimit({
  ...json('Demasiadas solicitudes de restablecimiento desde esta conexión.'),
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: ipKey,
});

/** Límite general de la API. */
export const apiLimiter = rateLimit({
  ...json('Demasiadas solicitudes.'),
  windowMs: 60 * 1000,
  limit: 300,
  keyGenerator: ipKey,
});
