import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDay,
  computeDays,
  dailyBreakdown,
  msToHoursMinutes,
  msToDecimalHours,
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
