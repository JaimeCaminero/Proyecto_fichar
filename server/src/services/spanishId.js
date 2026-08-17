/**
 * Validación de identificadores fiscales españoles: NIF, NIE y CIF.
 *
 * Hasta ahora solo se comprobaba la FORMA (una letra, unos dígitos, otra letra),
 * así que un NIF mal teclado entraba sin más y acababa impreso en el informe que
 * se entrega a la Inspección de Trabajo. Un documento con el NIF equivocado no
 * identifica a nadie. Aquí se verifica el dígito de control, que es lo que
 * detecta de verdad el error de teclado.
 */

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const NIE_PREFIX = { X: '0', Y: '1', Z: '2' };

/** Letra de control de un CIF, para las formas jurídicas que la usan. */
const CIF_CONTROL_LETTERS = 'JABCDEFGHI';

/**
 * Primera letra del CIF según cómo debe ser su carácter de control.
 * Las sociedades anónimas y limitadas (A, B) lo llevan numérico; las entidades
 * sin personalidad jurídica propia y los no residentes (N, P, Q, R, S, W, K) lo
 * llevan alfabético; el resto admite ambos.
 */
const CIF_NUMERIC_ONLY = new Set(['A', 'B', 'E', 'H']);
const CIF_LETTER_ONLY = new Set(['K', 'N', 'P', 'Q', 'R', 'S', 'W']);
const CIF_FIRST_LETTERS = 'ABCDEFGHJKLMNPQRSUVW';

/** Normaliza: sin espacios ni guiones, en mayúsculas. */
export function normalizeId(value) {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[\s.-]/g, '');
}

/** Letra que le corresponde a un número de DNI/NIE de 8 dígitos. */
function dniLetter(eightDigits) {
  return DNI_LETTERS[Number(eightDigits) % 23];
}

/**
 * Valida un NIF (DNI español) o un NIE.
 *   NIF: 8 dígitos + letra de control      → 12345678Z
 *   NIE: X, Y o Z + 7 dígitos + letra      → X1234567L
 */
export function isValidNifNie(value) {
  const id = normalizeId(value);

  if (/^[0-9]{8}[A-Z]$/.test(id)) {
    return id[8] === dniLetter(id.slice(0, 8));
  }

  if (/^[XYZ][0-9]{7}[A-Z]$/.test(id)) {
    // La letra inicial se sustituye por su dígito y se aplica el mismo cálculo.
    return id[8] === dniLetter(NIE_PREFIX[id[0]] + id.slice(1, 8));
  }

  return false;
}

/**
 * Valida un CIF: letra + 7 dígitos + carácter de control.
 *
 * El control se obtiene sumando los dígitos de posición par tal cual, y los de
 * posición impar duplicados y con sus cifras sumadas entre sí.
 */
export function isValidCif(value) {
  const id = normalizeId(value);
  if (!/^[A-Z][0-9]{7}[0-9A-J]$/.test(id)) return false;

  const first = id[0];
  if (!CIF_FIRST_LETTERS.includes(first)) return false;

  const digits = id.slice(1, 8);
  const control = id[8];

  let evenSum = 0; // posiciones 2, 4 y 6
  let oddSum = 0; // posiciones 1, 3, 5 y 7, duplicadas
  for (let i = 0; i < 7; i++) {
    const d = Number(digits[i]);
    if (i % 2 === 1) {
      evenSum += d;
    } else {
      const doubled = d * 2;
      oddSum += Math.floor(doubled / 10) + (doubled % 10);
    }
  }

  const expectedDigit = (10 - ((evenSum + oddSum) % 10)) % 10;
  const expectedLetter = CIF_CONTROL_LETTERS[expectedDigit];

  if (CIF_NUMERIC_ONLY.has(first)) return control === String(expectedDigit);
  if (CIF_LETTER_ONLY.has(first)) return control === expectedLetter;
  // El resto de formas jurídicas admiten cualquiera de los dos.
  return control === String(expectedDigit) || control === expectedLetter;
}

/** Acepta cualquiera de los tres: para campos que valen tanto para persona como para empresa. */
export function isValidSpanishId(value) {
  return isValidNifNie(value) || isValidCif(value);
}

/**
 * Calcula el carácter de control que le correspondería a un CIF incompleto.
 * Se usa en las pruebas para generar identificadores válidos.
 */
export function cifControlFor(firstLetterAndDigits) {
  const id = normalizeId(firstLetterAndDigits);
  const first = id[0];
  const digits = id.slice(1, 8);

  let evenSum = 0;
  let oddSum = 0;
  for (let i = 0; i < 7; i++) {
    const d = Number(digits[i]);
    if (i % 2 === 1) evenSum += d;
    else {
      const doubled = d * 2;
      oddSum += Math.floor(doubled / 10) + (doubled % 10);
    }
  }
  const digit = (10 - ((evenSum + oddSum) % 10)) % 10;
  return CIF_LETTER_ONLY.has(first) ? CIF_CONTROL_LETTERS[digit] : String(digit);
}

/** Igual, para el NIF: devuelve la letra que le toca a 8 dígitos. */
export function nifLetterFor(eightDigits) {
  return dniLetter(normalizeId(eightDigits).slice(0, 8));
}
