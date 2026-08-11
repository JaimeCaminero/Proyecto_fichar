import { z } from 'zod';

/**
 * Valida req[part] (body|query|params) con un esquema zod.
 * Sustituye el contenido por los datos parseados (tipados y saneados).
 */
export function validate(schema, part = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      return res.status(400).json({
        error: 'Datos de entrada no válidos',
        details: result.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      });
    }
    req[part === 'query' ? 'validatedQuery' : part] = result.data;
    next();
  };
}

// ---------- Esquemas reutilizables ----------
export const passwordSchema = z
  .string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres')
  .max(128, 'La contraseña es demasiado larga')
  .regex(/[a-záéíóúñ]/i, 'Debe contener al menos una letra')
  .regex(/[0-9]/, 'Debe contener al menos un número');

export const emailSchema = z.string().trim().toLowerCase().email('Email no válido').max(254);

export const nifRegex = /^[0-9XYZ][0-9]{6,7}[A-Z]$/i;

export const clockEventTypeSchema = z.enum(['in', 'pause_start', 'pause_end', 'out']);
