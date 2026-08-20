import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDay,
  computeDays,
  dailyBreakdown,
  msToHoursMinutes,
  msToDecimalHours,
  wallTimeToUtc,
} from '../src/services/timeCalc.js';

const H = 3600000;
const M = 60000;

/** Builds an event as the DB would return it (ISO string, UTC). */
const ev = (type, iso) => ({ type, event_time: iso });

describe('computeDay', () => {
  it('computes a complete day with one break', () => {
    // 09:00 -> 14:00 (5h work) + 15:00 -> 18:00 (3h work); 1h break
    const r = computeDay([
      ev('in', '2026-08-14T07:00:00Z'),
      ev('pause_start', '2026-08-14T12:00:00Z'),
      ev('pause_end', '2026-08-14T13:00:00Z'),
      ev('out', '2026-08-14T16:00:00Z'),
    ]);
    assert.equal(r.workedMs, 8 * H);
    assert.equal(r.breakMs, 1 * H);
    assert.equal(r.incomplete, false);
    assert.equal(r.periods.length, 3);
  });

  it('accumulates several breaks in the same day', () => {
    // work 09-11 (2h), break 15m, work 11:15-14 (2h45m), break 1h, work 15-18 (3h)
    const r = computeDay([
      ev('in', '2026-08-14T07:00:00Z'),
      ev('pause_start', '2026-08-14T09:00:00Z'),
      ev('pause_end', '2026-08-14T09:15:00Z'),
      ev('pause_start', '2026-08-14T12:00:00Z'),
      ev('pause_end', '2026-08-14T13:00:00Z'),
      ev('out', '2026-08-14T16:00:00Z'),
    ]);
    assert.equal(r.workedMs, 7 * H + 45 * M);
    assert.equal(r.breakMs, 1 * H + 15 * M);
    assert.equal(r.incomplete, false);
  });

  it('flags an unclosed work period as incomplete and counts nothing for it', () => {
    const r = computeDay([ev('in', '2026-08-14T07:00:00Z')]);
    assert.equal(r.workedMs, 0);
    assert.equal(r.breakMs, 0);
    assert.equal(r.incomplete, true);
  });

  it('counts closed work before an unclosed break (never invents break time)', () => {
    const r = computeDay([
      ev('in', '2026-08-14T07:00:00Z'),
      ev('pause_start', '2026-08-14T10:00:00Z'),
    ]);
    assert.equal(r.workedMs, 3 * H);
    assert.equal(r.breakMs, 0);
    assert.equal(r.incomplete, true);
  });

  it('handles an empty day', () => {
    const r = computeDay([]);
    assert.deepEqual({ workedMs: r.workedMs, breakMs: r.breakMs, incomplete: r.incomplete }, {
      workedMs: 0,
      breakMs: 0,
      incomplete: false,
    });
  });

  it('a lone clock-out contributes no time and is not flagged', () => {
    const r = computeDay([ev('out', '2026-08-14T16:00:00Z')]);
    assert.equal(r.workedMs, 0);
    assert.equal(r.breakMs, 0);
    assert.equal(r.incomplete, false);
  });

  it('an orphan pause_end opens a work segment and is flagged for review', () => {
    // Documented behavior: orphan events are never silently counted, they
    // surface as "incomplete" so an admin can correct them with audit trail.
    const r = computeDay([ev('pause_end', '2026-08-14T09:00:00Z')]);
    assert.equal(r.workedMs, 0);
    assert.equal(r.incomplete, true);
  });

  it('a duplicate clock-in restarts the open segment (last one wins)', () => {
    const r = computeDay([
      ev('in', '2026-08-14T07:00:00Z'),
      ev('in', '2026-08-14T08:00:00Z'),
      ev('out', '2026-08-14T10:00:00Z'),
    ]);
    assert.equal(r.workedMs, 2 * H);
    assert.equal(r.incomplete, false);
  });
});

describe('computeDays (Europe/Madrid civil day)', () => {
  it('assigns late-UTC events to the next Madrid day in summer (UTC+2)', () => {
    const days = computeDays([ev('in', '2026-08-13T23:30:00Z')], 'Europe/Madrid');
    assert.ok(days.has('2026-08-14'));
    assert.equal(days.size, 1);
  });

  it('assigns late-UTC events to the next Madrid day in winter (UTC+1)', () => {
    const days = computeDays([ev('in', '2026-01-15T23:30:00Z')], 'Europe/Madrid');
    assert.ok(days.has('2026-01-16'));
  });

  it('keeps events from different UTC days in the same Madrid day', () => {
    // 23:30Z and 00:30Z(+1) are 01:30 and 02:30 of the same Madrid day
    const days = computeDays(
      [ev('in', '2026-08-13T23:30:00Z'), ev('out', '2026-08-14T00:30:00Z')],
      'Europe/Madrid'
    );
    assert.equal(days.size, 1);
    assert.equal(days.get('2026-08-14').workedMs, 1 * H);
  });
});

describe('computeDays — shifts crossing midnight', () => {
  it('books a whole night shift on the day it started', () => {
    // In at 22:00 (Madrid) on the 10th, out at 06:00 on the 11th -> 8h on the 10th
    const days = computeDays([
      ev('in', '2026-03-10T21:00:00Z'),
      ev('out', '2026-03-11T05:00:00Z'),
    ]);
    assert.equal(days.get('2026-03-10').workedMs, 8 * H);
    assert.equal(days.get('2026-03-10').incomplete, false);
    assert.equal(days.get('2026-03-10').review, false);
    // One shift = one row: the 11th gets no phantom entry of its own
    assert.equal(days.has('2026-03-11'), false);
  });

  it('flags the period as crossing midnight so the report can mark it', () => {
    const days = computeDays([
      ev('in', '2026-03-10T21:00:00Z'),
      ev('out', '2026-03-11T05:00:00Z'),
    ]);
    const work = days.get('2026-03-10').periods.find((p) => p.kind === 'work');
    assert.equal(work.crossesMidnight, true);
  });

  it('books a night break on the day the break started', () => {
    // In 22:00, break 23:45-00:15, out 06:00 -> 7h30 worked, 30m break
    const days = computeDays([
      ev('in', '2026-03-10T21:00:00Z'),
      ev('pause_start', '2026-03-10T22:45:00Z'),
      ev('pause_end', '2026-03-10T23:15:00Z'),
      ev('out', '2026-03-11T05:00:00Z'),
    ]);
    const d10 = days.get('2026-03-10');
    assert.equal(d10.workedMs, 7 * H + 30 * M);
    assert.equal(d10.breakMs, 30 * M);
    assert.equal(d10.incomplete, false);
  });

  it('counts nothing and flags the day when a night shift was never closed', () => {
    const days = computeDays([ev('in', '2026-03-10T21:00:00Z')]);
    assert.equal(days.get('2026-03-10').workedMs, 0);
    assert.equal(days.get('2026-03-10').incomplete, true);
  });

  it('flags an impossibly long period for review (forgotten clock-out)', () => {
    // In on Monday, "out" on Wednesday: the time is counted, but surfaced
    const days = computeDays([
      ev('in', '2026-03-09T08:00:00Z'),
      ev('out', '2026-03-11T09:00:00Z'),
    ]);
    assert.equal(days.get('2026-03-09').review, true);
    assert.equal(days.get('2026-03-09').workedMs, 49 * H);
  });
});

describe('computeDays — cierre automático del sistema', () => {
  // El origen del marcaje viaja en la fila, igual que lo devuelve la consulta.
  const evs = (type, iso, source = 'web') => ({ type, event_time: iso, source });

  it('marca la jornada cuando la salida la puso el sistema', () => {
    const days = computeDays([
      evs('in', '2026-08-17T06:00:00Z'),
      evs('out', '2026-08-17T18:00:00Z', 'auto'),
    ]);
    const d = days.get('2026-08-17');
    assert.equal(d.autoClosed, true);
    assert.equal(d.workedMs, 12 * H);
  });

  it('no marca nada cuando la salida la fichó la persona', () => {
    const days = computeDays([
      evs('in', '2026-08-17T06:00:00Z'),
      evs('out', '2026-08-17T14:00:00Z'),
    ]);
    assert.equal(days.get('2026-08-17').autoClosed, false);
  });

  it('atribuye la marca al día de la jornada, no al de la salida', () => {
    // Turno de noche cerrado por el sistema ya en el día siguiente
    const days = computeDays([
      evs('in', '2026-08-17T20:00:00Z'),
      evs('out', '2026-08-18T08:00:00Z', 'auto'),
    ]);
    assert.equal(days.get('2026-08-17').autoClosed, true);
    assert.equal(days.has('2026-08-18'), false);
  });

  it('un cierre automático sobre un descanso abierto no inventa tiempo de trabajo', () => {
    // Entra 08:00, se va a comer a las 12:00 y nadie cierra: el sistema pone la
    // salida a las 20:00. Solo cuentan como trabajo las 4 h anteriores al descanso.
    const days = computeDays([
      evs('in', '2026-08-17T06:00:00Z'),
      evs('pause_start', '2026-08-17T10:00:00Z'),
      evs('out', '2026-08-17T18:00:00Z', 'auto'),
    ]);
    const d = days.get('2026-08-17');
    assert.equal(d.workedMs, 4 * H);
    assert.equal(d.breakMs, 8 * H);
    assert.equal(d.autoClosed, true);
  });
});

describe('dailyBreakdown', () => {
  it('sorts by date and filters by month', () => {
    const rows = dailyBreakdown(
      [
        ev('in', '2026-07-31T20:00:00Z'), // 22:00 on 31/07 (Madrid)
        ev('out', '2026-08-01T04:00:00Z'), // 06:00 on 01/08
        ev('in', '2026-08-03T07:00:00Z'),
        ev('out', '2026-08-03T15:00:00Z'),
      ],
      { month: '2026-08' }
    );
    // The shift started on 31/07 belongs to July, not to August
    assert.deepEqual(rows.map((r) => r.date), ['2026-08-03']);
    assert.equal(rows[0].workedMs, 8 * H);
  });
});

describe('wallTimeToUtc (Europe/Madrid)', () => {
  it('applies the summer offset (CEST, UTC+2)', () => {
    // 14/08 08:00 in Madrid is 06:00 UTC
    assert.equal(wallTimeToUtc('2026-08-14', '08:00').toISOString(), '2026-08-14T06:00:00.000Z');
  });

  it('applies the winter offset (CET, UTC+1)', () => {
    // 15/01 08:00 in Madrid is 07:00 UTC
    assert.equal(wallTimeToUtc('2026-01-15', '08:00').toISOString(), '2026-01-15T07:00:00.000Z');
  });

  it('handles the spring-forward night (clocks jump 02:00 -> 03:00)', () => {
    // On 29/03/2026 Spain moves to CEST. 01:30 is still CET, 04:00 already CEST.
    assert.equal(wallTimeToUtc('2026-03-29', '01:30').toISOString(), '2026-03-29T00:30:00.000Z');
    assert.equal(wallTimeToUtc('2026-03-29', '04:00').toISOString(), '2026-03-29T02:00:00.000Z');
  });

  it('handles the autumn fall-back night (clocks go 03:00 -> 02:00)', () => {
    // On 25/10/2026 Spain returns to CET. 01:00 is CEST, 04:00 already CET.
    assert.equal(wallTimeToUtc('2026-10-25', '01:00').toISOString(), '2026-10-24T23:00:00.000Z');
    assert.equal(wallTimeToUtc('2026-10-25', '04:00').toISOString(), '2026-10-25T03:00:00.000Z');
  });

  it('round-trips with the civil day key', () => {
    // A night shift starting at 22:00 must still belong to its own civil day
    const start = wallTimeToUtc('2026-08-14', '22:00');
    const days = computeDays([
      { type: 'in', event_time: start.toISOString() },
      { type: 'out', event_time: new Date(start.getTime() + 8 * H).toISOString() },
    ]);
    assert.equal(days.get('2026-08-14').workedMs, 8 * H);
  });

  it('rejects malformed input instead of producing an Invalid Date', () => {
    assert.throws(() => wallTimeToUtc('no-es-fecha', '08:00'));
  });
});

describe('msToHoursMinutes', () => {
  it('formats zero, positive and negative durations', () => {
    assert.equal(msToHoursMinutes(0), '0h 00m');
    assert.equal(msToHoursMinutes(8 * H + 30 * M), '8h 30m');
    assert.equal(msToHoursMinutes(-(1 * H + 30 * M)), '-1h 30m');
  });

  it('rounds to the nearest minute', () => {
    assert.equal(msToHoursMinutes(61 * 1000), '0h 01m');
    assert.equal(msToHoursMinutes(8 * H - 1), '8h 00m');
  });
});

describe('msToDecimalHours', () => {
  it('converts to decimal hours with 2 decimals', () => {
    assert.equal(msToDecimalHours(H), 1);
    assert.equal(msToDecimalHours(90 * M), 1.5);
    assert.equal(msToDecimalHours(8 * H), 8);
  });
});
