import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectFileType, safeFilename } from '../src/services/fileType.js';

const buf = (...bytes) => Buffer.from(bytes);

describe('detectFileType', () => {
  it('reconoce un PDF por su firma', () => {
    const t = detectFileType(Buffer.from('%PDF-1.7\nresto', 'latin1'), 'acuerdo.pdf');
    assert.equal(t.mime, 'application/pdf');
  });

  it('reconoce PNG y JPEG', () => {
    const png = buf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00);
    const jpg = buf(0xff, 0xd8, 0xff, 0xe0, 0x00);
    assert.equal(detectFileType(png, 'foto.png').mime, 'image/png');
    assert.equal(detectFileType(jpg, 'foto.jpg').mime, 'image/jpeg');
  });

  it('rechaza un ejecutable aunque se llame .pdf', () => {
    // El caso que justifica mirar el contenido: el nombre y el Content-Type los
    // elige quien sube el fichero.
    assert.equal(detectFileType(Buffer.from('MZ\x90\x00', 'latin1'), 'acuerdo.pdf'), null);
  });

  it('rechaza un PDF con la firma desplazada', () => {
    assert.equal(detectFileType(Buffer.from('  %PDF-1.7', 'latin1'), 'x.pdf'), null);
  });

  it('acepta DOCX y ODT, que son ZIP, resolviendo por la extensión', () => {
    const zip = buf(0x50, 0x4b, 0x03, 0x04, 0x00);
    assert.match(detectFileType(zip, 'pacto.docx').mime, /wordprocessingml/);
    assert.match(detectFileType(zip, 'pacto.odt').mime, /opendocument/);
  });

  it('no acepta un ZIP que no se presenta como documento', () => {
    // Un .zip cualquiera podría llevar dentro cualquier cosa.
    assert.equal(detectFileType(buf(0x50, 0x4b, 0x03, 0x04, 0x00), 'cosas.zip'), null);
  });

  it('no se rompe con un buffer vacío o diminuto', () => {
    assert.equal(detectFileType(Buffer.alloc(0), 'x.pdf'), null);
    assert.equal(detectFileType(buf(0x25, 0x50), 'x.pdf'), null);
  });
});

describe('safeFilename', () => {
  it('quita acentos y caracteres que romperían la cabecera', () => {
    assert.equal(safeFilename('acuerdo jornada "2026".pdf'), 'acuerdo_jornada_2026_.pdf');
  });

  it('neutraliza intentos de salirse del directorio', () => {
    assert.equal(safeFilename('../../etc/passwd'), 'etc_passwd');
  });

  it('recurre al nombre de reserva si no queda nada utilizable', () => {
    assert.equal(safeFilename('///', 'documento.pdf'), 'documento.pdf');
  });

  it('acorta nombres desmesurados', () => {
    assert.ok(safeFilename('a'.repeat(400)).length <= 120);
  });
});
