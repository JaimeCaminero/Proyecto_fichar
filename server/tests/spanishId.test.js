import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cifControlFor,
  isValidCif,
  isValidNifNie,
  isValidSpanishId,
  nifLetterFor,
  normalizeId,
} from '../src/services/spanishId.js';

describe('isValidNifNie', () => {
  it('accepts a well-formed DNI', () => {
    assert.equal(isValidNifNie('12345678Z'), true);
    assert.equal(isValidNifNie('87654321X'), true);
    assert.equal(isValidNifNie('00000000T'), true);
  });

  it('rejects a DNI whose control letter does not match', () => {
    // The classic typo: right digits, wrong letter
    assert.equal(isValidNifNie('12345678A'), false);
    assert.equal(isValidNifNie('00000000A'), false);
    // Values previously accepted by the old format-only regex
    assert.equal(isValidNifNie('23456789A'), false);
    assert.equal(isValidNifNie('34567890B'), false);
  });

  it('accepts a well-formed NIE', () => {
    // X1234567 -> 01234567 % 23 = 10 -> 'L'
    assert.equal(isValidNifNie('X1234567L'), true);
    assert.equal(isValidNifNie('Y1234567X'), true);
    assert.equal(isValidNifNie('Z1234567R'), true);
  });

  it('rejects a NIE with the wrong control letter', () => {
    assert.equal(isValidNifNie('X1234567A'), false);
  });

  it('normalises spaces, dots and dashes', () => {
    assert.equal(isValidNifNie('12.345.678-Z'), true);
    assert.equal(isValidNifNie(' 12345678z '), true);
  });

  it('rejects anything that is not a NIF or NIE at all', () => {
    for (const bad of ['', 'ABCDEFGHI', '1234567Z', '123456789Z', 'W1234567A', null, undefined]) {
      assert.equal(isValidNifNie(bad), false, `deberia rechazar ${bad}`);
    }
  });

  it('does not accept a CIF as a personal id', () => {
    assert.equal(isValidNifNie('B00000000'), false);
  });
});

describe('isValidCif', () => {
  it('accepts a CIF whose control is numeric (A, B, E, H)', () => {
    assert.equal(isValidCif('B00000000'), true);
    // A58818501 is a widely used documentation example
    assert.equal(isValidCif('A58818501'), true);
  });

  it('accepts a CIF whose control is a letter (N, P, Q, R, S, W, K)', () => {
    // Control computed for each prefix, so the test does not depend on real firms
    for (const prefix of ['N', 'P', 'Q', 'R', 'S', 'W', 'K']) {
      const body = `${prefix}1234567`;
      const cif = body + cifControlFor(body);
      assert.equal(isValidCif(cif), true, `${cif} deberia ser valido`);
    }
  });

  it('rejects the wrong control character', () => {
    assert.equal(isValidCif('B00000001'), false);
    assert.equal(isValidCif('A58818502'), false);
  });

  it('demands a letter where a digit is not allowed, and vice versa', () => {
    // P requires a letter: the numeric control must not pass
    const pBody = 'P1234567';
    const pLetter = cifControlFor(pBody);
    assert.equal(isValidCif(pBody + pLetter), true);
    assert.equal(isValidCif(`${pBody}0`), false);
  });

  it('rejects letters that no legal form uses', () => {
    // I, O, T, X, Y, Z are not valid CIF prefixes
    for (const bad of ['I1234567', 'O1234567', 'T1234567']) {
      assert.equal(isValidCif(bad + cifControlFor(bad)), false, `deberia rechazar ${bad}`);
    }
  });

  it('rejects malformed input', () => {
    for (const bad of ['', 'B0000000', 'B000000000', '000000000', null, undefined]) {
      assert.equal(isValidCif(bad), false, `deberia rechazar ${bad}`);
    }
  });
});

describe('helpers', () => {
  it('nifLetterFor returns the expected control letter', () => {
    assert.equal(nifLetterFor('12345678'), 'Z');
    assert.equal(nifLetterFor('00000000'), 'T');
  });

  it('cifControlFor produces a control the validator accepts', () => {
    for (const body of ['B12345670', 'A9876543', 'G1112223']) {
      const seven = body.slice(0, 8);
      assert.equal(isValidCif(seven + cifControlFor(seven)), true, seven);
    }
  });

  it('normalizeId strips separators and upcases', () => {
    assert.equal(normalizeId(' b-00.000 000 '), 'B00000000');
  });

  it('isValidSpanishId accepts both people and companies', () => {
    assert.equal(isValidSpanishId('12345678Z'), true);
    assert.equal(isValidSpanishId('B00000000'), true);
    assert.equal(isValidSpanishId('12345678A'), false);
  });
});
