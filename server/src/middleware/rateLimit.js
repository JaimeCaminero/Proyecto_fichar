import rateLimit from 'express-rate-limit';

const json = (message) => ({
  statusCode: 429,
  message,
  headers: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: message }),
});

/** Login: máx. 10 intentos / 10 min por IP (anti fuerza bruta). */
export const loginLimiter = rateLimit({
  ...json('Demasiados intentos de inicio de sesión. Inténtalo más tarde.'),
  windowMs: 10 * 60 * 1000,
  limit: 10,
});

/** Endpoints sensibles (invitaciones, set-password). */
export const sensitiveLimiter = rateLimit({
  ...json('Demasiadas solicitudes. Inténtalo más tarde.'),
  windowMs: 10 * 60 * 1000,
  limit: 20,
});

/**
 * Solicitud de restablecimiento de contraseña: más estricto que el resto porque
 * cada petición manda un correo a un tercero (evita usarlo para inundar buzones).
 */
export const forgotPasswordLimiter = rateLimit({
  ...json('Demasiadas solicitudes de restablecimiento. Inténtalo dentro de un rato.'),
  windowMs: 15 * 60 * 1000,
  limit: 5,
});

/** Límite general de la API. */
export const apiLimiter = rateLimit({
  ...json('Demasiadas solicitudes.'),
  windowMs: 60 * 1000,
  limit: 300,
});
