import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  absenceDaySet,
  classifyMonth,
  daysOfMonth,
  easterSunday,
  expectedForMonth,
  nationalHolidays,
  weekdayOf,
} from '../src/services/workCalendar.js';
import { classifyOvertime, complementaryStatus, yearlyCapStatus } from '../src/services/overtime.js';

const H = 3600000;

describe('easterSunday', () => {
  it('matches known Easter dates', () => {
    // Reference dates for the Gregorian calendar
    assert.equal(easterSunday(2024).toISOString().slice(0, 10), '2024-03-31');
    assert.equal(easterSunday(2025).toISOString().slice(0, 10), '2025-04-20');
    assert.equal(easterSunday(2026).toISOString().slice(0, 10), '2026-04-05');
    assert.equal(easterSunday(2027).toISOString().slice(0, 10), '2027-03-28');
  });
});

describe('nationalHolidays', () => {
  it('includes the ten Spanish national holidays', () => {
    const days = nationalHolidays(2026).map((h) => h.day);
    for (const d of [
      '2026-01-01', '2026-01-06', '2026-05-01', '2026-08-15',
      '2026-10-12', '2026-11-01', '2026-12-06', '2026-12-08', '2026-12-25',
    ]) {
      assert.ok(days.includes(d), `falta ${d}`);
    }
  });

  it('computes Good Friday, which moves every year', () => {
    // Easter 2026 = 5 April, so Good Friday = 3 April
    const gf = nationalHolidays(2026).find((h) => h.name === 'Viernes Santo');
    assert.equal(gf.day, '2026-04-03');
    const gf27 = nationalHolidays(2027).find((h) => h.name === 'Viernes Santo');
    assert.equal(gf27.day, '2027-03-26');
  });

  it('returns them sorted', () => {
    const days = nationalHolidays(2026).map((h) => h.day);
    assert.deepEqual(days, [...days].sort());
  });
});

describe('weekdayOf y daysOfMonth', () => {
  it('numbers Monday as 1 and Sunday as 7', () => {
    assert.equal(weekdayOf('2026-08-17'), 1); // lunes
    assert.equal(weekdayOf('2026-08-22'), 6); // sábado
    assert.equal(weekdayOf('2026-08-23'), 7); // domingo
  });

  it('handles month length, leap years included', () => {
    assert.equal(daysOfMonth('2026-02').length, 28);
    assert.equal(daysOfMonth('2024-02').length, 29);
    assert.equal(daysOfMonth('2026-08').length, 31);
  });
});

describe('classifyMonth', () => {
  it('marks weekends as rest days', () => {
    const c = classifyMonth({ month: '2026-08' });
    assert.equal(c.get('2026-08-17'), 'laborable'); // lunes
    assert.equal(c.get('2026-08-22'), 'descanso');  // sábado
    assert.equal(c.get('2026-08-23'), 'descanso');  // domingo
  });

  it('a holiday wins over a working day', () => {
    const c = classifyMonth({ month: '2026-08', holidays: new Set(['2026-08-17']) });
    assert.equal(c.get('2026-08-17'), 'festivo');
  });

  it('a holiday also wins over an absence, so it does not consume holiday entitlement', () => {
    const c = classifyMonth({
      month: '2026-08',
      holidays: new Set(['2026-08-17']),
      absenceDays: new Set(['2026-08-17']),
    });
    assert.equal(c.get('2026-08-17'), 'festivo');
  });

  it('honours a six-day working week', () => {
    const c = classifyMonth({ month: '2026-08', workdaysPerWeek: 6 });
    assert.equal(c.get('2026-08-22'), 'laborable'); // sábado sí se trabaja
    assert.equal(c.get('2026-08-23'), 'descanso');  // domingo no
  });

  it('does not classify beyond `until`', () => {
    const c = classifyMonth({ month: '2026-08', until: '2026-08-10' });
    assert.equal(c.get('2026-08-10'), 'laborable');
    assert.equal(c.get('2026-08-11'), 'futuro');
  });
});

describe('expectedForMonth', () => {
  it('discounts holidays from the expected month', () => {
    // Agosto de 2026 tiene 21 días de lunes a viernes; el 15 cae en sábado, así
    // que ese festivo no resta jornada laborable.
    const sinFestivos = expectedForMonth({
      month: '2026-08', weeklyHours: 40, holidays: new Set(), absenceDays: new Set(),
    });
    const conFestivo = expectedForMonth({
      month: '2026-08', weeklyHours: 40,
      holidays: new Set(['2026-08-17']), absenceDays: new Set(),
    });
    assert.equal(conFestivo.workableDays, sinFestivos.workableDays - 1);
    assert.equal(conFestivo.expectedMs, sinFestivos.expectedMs - 8 * H);
  });

  it('discounts absences too', () => {
    const r = expectedForMonth({
      month: '2026-08', weeklyHours: 40,
      holidays: new Set(),
      absenceDays: new Set(['2026-08-17', '2026-08-18', '2026-08-19']),
    });
    const base = expectedForMonth({
      month: '2026-08', weeklyHours: 40, holidays: new Set(), absenceDays: new Set(),
    });
    assert.equal(r.workableDays, base.workableDays - 3);
    assert.equal(r.absenceDays, 3);
  });

  it('derives the daily ordinary shift from the contract', () => {
    const cinco = expectedForMonth({ month: '2026-08', weeklyHours: 40, workdaysPerWeek: 5 });
    assert.equal(cinco.dailyOrdinaryMs, 8 * H);
    const seis = expectedForMonth({ month: '2026-08', weeklyHours: 30, workdaysPerWeek: 6 });
    assert.equal(seis.dailyOrdinaryMs, 5 * H);
  });
});

describe('absenceDaySet', () => {
  it('expands a range into every day, both ends included', () => {
    const s = absenceDaySet([{ start_day: '2026-08-17', end_day: '2026-08-19' }]);
    assert.deepEqual([...s].sort(), ['2026-08-17', '2026-08-18', '2026-08-19']);
  });

  it('handles a single-day absence', () => {
    const s = absenceDaySet([{ start_day: '2026-08-17', end_day: '2026-08-17' }]);
    assert.deepEqual([...s], ['2026-08-17']);
  });

  it('handles a range crossing a month boundary', () => {
    const s = absenceDaySet([{ start_day: '2026-07-31', end_day: '2026-08-02' }]);
    assert.deepEqual([...s].sort(), ['2026-07-31', '2026-08-01', '2026-08-02']);
  });
});

describe('classifyOvertime', () => {
  const clases = (pairs) => new Map(pairs);

  it('splits ordinary and overtime hours on a working day', () => {
    const r = classifyOvertime({
      days: [{ date: '2026-08-17', workedMs: 10 * H }],
      classes: clases([['2026-08-17', 'laborable']]),
      dailyOrdinaryMs: 8 * H,
    });
    assert.equal(r.days[0].ordinaryMs, 8 * H);
    assert.equal(r.days[0].overtimeMs, 2 * H);
    assert.equal(r.totals.overtimeMs, 2 * H);
  });

  it('generates no overtime when the day falls short', () => {
    const r = classifyOvertime({
      days: [{ date: '2026-08-17', workedMs: 6 * H }],
      classes: clases([['2026-08-17', 'laborable']]),
      dailyOrdinaryMs: 8 * H,
    });
    assert.equal(r.days[0].ordinaryMs, 6 * H);
    assert.equal(r.days[0].overtimeMs, 0);
  });

  it('keeps work on a holiday in its own bucket, not as overtime', () => {
    // Su retribución y su tratamiento son distintos: mezclarlos daría una cifra
    // que no sirve para la nómina.
    const r = classifyOvertime({
      days: [{ date: '2026-08-15', workedMs: 5 * H }],
      classes: clases([['2026-08-15', 'festivo']]),
      dailyOrdinaryMs: 8 * H,
    });
    assert.equal(r.days[0].overtimeMs, 0);
    assert.equal(r.days[0].nonWorkingMs, 5 * H);
    assert.equal(r.totals.nonWorkingDayMs, 5 * H);
    assert.equal(r.totals.ordinaryMs, 0);
  });

  it('does the same for a weekly rest day and for an absence', () => {
    const r = classifyOvertime({
      days: [
        { date: '2026-08-22', workedMs: 4 * H },
        { date: '2026-08-24', workedMs: 3 * H },
      ],
      classes: clases([['2026-08-22', 'descanso'], ['2026-08-24', 'ausencia']]),
      dailyOrdinaryMs: 8 * H,
    });
    assert.equal(r.totals.nonWorkingDayMs, 7 * H);
    assert.equal(r.totals.overtimeMs, 0);
  });

  it('flags days over the nine legal ordinary hours', () => {
    const r = classifyOvertime({
      days: [
        { date: '2026-08-17', workedMs: 9 * H },
        { date: '2026-08-18', workedMs: 9 * H + 1 },
      ],
      classes: clases([['2026-08-17', 'laborable'], ['2026-08-18', 'laborable']]),
      dailyOrdinaryMs: 8 * H,
    });
    assert.equal(r.days[0].overLegalDaily, false);
    assert.equal(r.days[1].overLegalDaily, true);
    assert.equal(r.totals.daysOverLegalDaily, 1);
  });

  it('totals reconcile with the time actually worked', () => {
    const days = [
      { date: '2026-08-17', workedMs: 10 * H }, // laborable
      { date: '2026-08-15', workedMs: 5 * H },  // festivo
      { date: '2026-08-18', workedMs: 7 * H },  // laborable
    ];
    const r = classifyOvertime({
      days,
      classes: clases([
        ['2026-08-17', 'laborable'], ['2026-08-15', 'festivo'], ['2026-08-18', 'laborable'],
      ]),
      dailyOrdinaryMs: 8 * H,
    });
    const real = days.reduce((a, d) => a + d.workedMs, 0);
    assert.equal(r.totals.workedMs, real);
  });
});

describe('yearlyCapStatus', () => {
  it('warns from 80% of the cap', () => {
    assert.equal(yearlyCapStatus({ overtimeHoursYear: 63, cap: 80 }).warning, false);
    assert.equal(yearlyCapStatus({ overtimeHoursYear: 64, cap: 80 }).warning, true);
    assert.equal(yearlyCapStatus({ overtimeHoursYear: 80, cap: 80 }).warning, true);
  });

  it('reports the cap as exceeded once past it', () => {
    const r = yearlyCapStatus({ overtimeHoursYear: 81, cap: 80 });
    assert.equal(r.exceeded, true);
    assert.equal(r.warning, false); // ya no es aviso: es exceso
    assert.equal(r.remaining, 0);
  });

  it('handles a cap of zero without dividing by it', () => {
    const r = yearlyCapStatus({ overtimeHoursYear: 5, cap: 0 });
    assert.equal(r.pct, 0);
    assert.equal(r.exceeded, false);
  });
});

describe('tiempo parcial: horas complementarias (art. 12.4.c ET)', () => {
  const clases = (pairs) => new Map(pairs);

  it('no genera extraordinarias: el exceso son complementarias', () => {
    // Un contrato a tiempo parcial NO admite horas extraordinarias. Confundirlas
    // no es un matiz de vocabulario: cambia el régimen y la retribución.
    const r = classifyOvertime({
      days: [{ date: '2026-08-17', workedMs: 6 * H }],
      classes: clases([['2026-08-17', 'laborable']]),
      dailyOrdinaryMs: 4 * H,
      partTime: true,
    });
    assert.equal(r.days[0].ordinaryMs, 4 * H);
    assert.equal(r.days[0].overtimeMs, 0);
    assert.equal(r.days[0].complementaryMs, 2 * H);
    assert.equal(r.totals.overtimeMs, 0);
    assert.equal(r.totals.complementaryMs, 2 * H);
    assert.equal(r.totals.partTime, true);
  });

  it('el mismo exceso a jornada completa sí es extraordinaria', () => {
    const r = classifyOvertime({
      days: [{ date: '2026-08-17', workedMs: 6 * H }],
      classes: clases([['2026-08-17', 'laborable']]),
      dailyOrdinaryMs: 4 * H,
      partTime: false,
    });
    assert.equal(r.totals.overtimeMs, 2 * H);
    assert.equal(r.totals.complementaryMs, 0);
  });

  it('el trabajo en festivo sigue en su cubo, también a tiempo parcial', () => {
    const r = classifyOvertime({
      days: [{ date: '2026-08-15', workedMs: 5 * H }],
      classes: clases([['2026-08-15', 'festivo']]),
      dailyOrdinaryMs: 4 * H,
      partTime: true,
    });
    assert.equal(r.totals.complementaryMs, 0);
    assert.equal(r.totals.nonWorkingDayMs, 5 * H);
  });

  it('el total trabajado cuadra sumando los cuatro cubos', () => {
    const r = classifyOvertime({
      days: [
        { date: '2026-08-17', workedMs: 6 * H },
        { date: '2026-08-15', workedMs: 3 * H },
      ],
      classes: clases([['2026-08-17', 'laborable'], ['2026-08-15', 'festivo']]),
      dailyOrdinaryMs: 4 * H,
      partTime: true,
    });
    assert.equal(r.totals.workedMs, 9 * H);
  });
});

describe('complementaryStatus', () => {
  it('aplica el 30% del art. 12.5 cuando no se indica otro tope', () => {
    const c = complementaryStatus({ ordinaryHours: 80, complementaryHours: 10 });
    assert.equal(c.limitPct, 30);
    assert.equal(c.limit, 24);
    assert.equal(c.exceeded, false);
    assert.equal(c.remaining, 14);
  });

  it('respeta el tope ampliado por convenio', () => {
    const c = complementaryStatus({
      ordinaryHours: 80, complementaryHours: 30, agreedPct: 60,
    });
    assert.equal(c.limit, 48);
    assert.equal(c.agreed, true);
    assert.equal(c.exceeded, false);
  });

  it('avisa antes de llegar al tope, no después', () => {
    const c = complementaryStatus({
      ordinaryHours: 100, complementaryHours: 25, agreedPct: 30,
    });
    assert.equal(c.warning, true);
    assert.equal(c.exceeded, false);
  });

  it('marca el exceso sobre el tope pactado', () => {
    const c = complementaryStatus({
      ordinaryHours: 100, complementaryHours: 35, agreedPct: 30,
    });
    assert.equal(c.exceeded, true);
    assert.equal(c.remaining, 0);
  });

  it('señala las complementarias sin pacto que las ampare', () => {
    // Es lo más grave que puede detectar: horas hechas sin el pacto escrito que
    // el art. 12.5 exige. Aunque quepan en el 30%, no deberían existir.
    const c = complementaryStatus({ ordinaryHours: 80, complementaryHours: 5 });
    assert.equal(c.agreed, false);
    assert.equal(c.withoutAgreement, true);
  });

  it('sin complementarias no hay nada que avisar', () => {
    const c = complementaryStatus({ ordinaryHours: 80, complementaryHours: 0 });
    assert.equal(c.withoutAgreement, false);
    assert.equal(c.exceeded, false);
    assert.equal(c.pct, 0);
  });
});
