import { z } from 'zod';
import { isValidCif, isValidNifNie, normalizeId } from '../services/spanishId.js';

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

/**
 * NIF o NIE con el dígito de control comprobado.
 *
 * La versión anterior solo miraba la forma, así que un NIF mal teclado pasaba y
 * terminaba impreso en el informe que se entrega a la Inspección. Se normaliza
 * (mayúsculas, sin puntos ni guiones) antes de validar, para que dé igual cómo lo
 * escriba quien rellena el formulario.
 */
export const nifNieSchema = z
  .string()
  .trim()
  .transform(normalizeId)
  .refine(isValidNifNie, 'NIF/NIE no válido: revisa la letra de control');

/** CIF con el carácter de control comprobado. */
export const cifSchema = z
  .string()
  .trim()
  .transform(normalizeId)
  .refine(isValidCif, 'CIF no válido: revisa el dígito o la letra de control');

export const clockEventTypeSchema = z.enum(['in', 'pause_start', 'pause_end', 'out']);
