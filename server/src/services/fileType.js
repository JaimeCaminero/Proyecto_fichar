/**
 * Comprobación del tipo real de un fichero subido.
 *
 * El `Content-Type` que declara el navegador es un dato que envía el cliente, así
 * que no vale como control: se mira el contenido. Esto no convierte la subida en
 * segura por sí sola —de eso se encargan además el tamaño, la lista blanca y el
 * servir siempre como adjunto— pero cierra el caso más burdo: subir un ejecutable
 * llamándolo «acuerdo.pdf».
 */

/** Tipos admitidos, con su firma binaria. */
const SIGNATURES = [
  {
    mime: 'application/pdf',
    ext: 'pdf',
    label: 'PDF',
    test: (b) => b.length > 4 && b.toString('latin1', 0, 5) === '%PDF-',
  },
  {
    mime: 'image/png',
    ext: 'png',
    label: 'PNG',
    test: (b) =>
      b.length > 8 &&
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  },
  {
    mime: 'image/jpeg',
    ext: 'jpg',
    label: 'JPEG',
    test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    // DOCX y ODT son contenedores ZIP. No se distingue uno de otro por la firma,
    // así que se resuelve por la extensión declarada dentro de este mismo grupo.
    mime: 'application/zip',
    ext: 'docx',
    label: 'documento ofimático (DOCX/ODT)',
    test: (b) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05),
  },
];

const ZIP_EXTENSIONS = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
};

export const ALLOWED_LABELS = 'PDF, PNG, JPEG, DOCX u ODT';

/**
 * Identifica el tipo de un buffer.
 *
 * @param {Buffer} buffer
 * @param {string} filename  nombre declarado, solo para desempatar DOCX/ODT
 * @returns {{mime:string, ext:string, label:string}|null}
 */
export function detectFileType(buffer, filename = '') {
  const match = SIGNATURES.find((s) => s.test(buffer));
  if (!match) return null;

  if (match.mime === 'application/zip') {
    const ext = String(filename).toLowerCase().split('.').pop();
    const mime = ZIP_EXTENSIONS[ext];
    // Un ZIP que no se presenta como documento ofimático no entra: podría ser
    // cualquier cosa empaquetada.
    if (!mime) return null;
    return { mime, ext, label: match.label };
  }

  return { mime: match.mime, ext: match.ext, label: match.label };
}

/** Nombre de fichero seguro para la cabecera Content-Disposition. */
export function safeFilename(name, fallback = 'documento') {
  const clean = String(name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 120);
  return clean || fallback;
}
