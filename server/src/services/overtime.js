/**
 * Registro de horas extraordinarias (art. 35.5 ET).
 *
 * El artículo exige registrar día a día y **totalizar en el periodo fijado para el
 * abono**, entregando copia del resumen a la persona trabajadora. Hasta ahora la
 * aplicación solo mostraba un «balance» frente a la jornada contratada, que no es
 * lo mismo y así estaba etiquetado.
 *
 * Qué se calcula y por qué, día a día:
 *
 *  · En día LABORABLE, el tiempo efectivo hasta la jornada diaria ordinaria son
 *    horas ordinarias; lo que exceda son extraordinarias.
 *
 *  · En día FESTIVO, de DESCANSO semanal o de AUSENCIA no hay jornada ordinaria
 *    que cumplir, así que todo el tiempo trabajado va a un cubo aparte:
 *    «trabajo en día no laborable». No se mete en el mismo saco que las
 *    extraordinarias porque su tratamiento y su retribución son distintos, y
 *    mezclarlos daría una cifra que no sirve para la nómina.
 *
 *  · Se marca aparte el exceso sobre las 9 horas ordinarias diarias del
 *    art. 34.3 ET, que es un límite distinto del de la jornada contratada: se
 *    puede superar solo si lo permite el convenio o un acuerdo de empresa.
 *
 * Lo que este módulo NO decide: si las extraordinarias se abonan o se compensan
 * con descanso (art. 35.1), ni si son de fuerza mayor. Eso es una decisión de la
 * empresa que no se puede inferir de los marcajes, y el tope anual del art. 35.2
 * solo cuenta las abonadas. Por eso el aviso de tope se presenta como
 * «extraordinarias registradas», no como «horas que cuentan para el tope».
 */

/** Máximo de horas ordinarias al día (art. 34.3 ET), salvo distribución irregular. */
export const LEGAL_DAILY_ORDINARY_HOURS = 9;

/**
 * Tope legal de horas complementarias pactadas: 30% de las ordinarias
 * (art. 12.5.c ET), ampliable por convenio colectivo hasta el 60%.
 */
export const DEFAULT_COMPLEMENTARY_PCT = 30;

/**
 * Clasifica las horas de cada jornada del mes.
 *
 * @param {object} p
 * @param {Array}  p.days             salida de `dailyBreakdown` (una entrada por jornada)
 * @param {Map}    p.classes          día → 'laborable'|'festivo'|'ausencia'|'descanso'|'futuro'
 * @param {number} p.dailyOrdinaryMs  jornada diaria ordinaria en ms
 * @param {boolean} [p.partTime]      contrato a tiempo parcial: el exceso son
 *                                    horas COMPLEMENTARIAS, no extraordinarias
 * @returns {{days:Array, totals:object}}
 */
export function classifyOvertime({ days, classes, dailyOrdinaryMs, partTime = false }) {
  const legalDailyMs = LEGAL_DAILY_ORDINARY_HOURS * 3600000;

  let ordinaryMs = 0;
  let overtimeMs = 0;
  let complementaryMs = 0;
  let nonWorkingDayMs = 0;
  let daysOverLegalDaily = 0;

  const out = days.map((d) => {
    const kind = classes.get(d.date) ?? 'laborable';
    const worked = d.workedMs;

    let ordinary = 0;
    let overtime = 0;
    let complementary = 0;
    let nonWorking = 0;

    if (kind === 'laborable') {
      ordinary = Math.min(worked, dailyOrdinaryMs);
      const excess = Math.max(0, worked - dailyOrdinaryMs);
      // A tiempo parcial no existen las extraordinarias: el exceso sobre la
      // jornada son complementarias (art. 12.4.c ET), con otro régimen y otro
      // tope. Van a un cubo distinto para que la nómina no las confunda.
      if (partTime) complementary = excess;
      else overtime = excess;
    } else {
      // Festivo, descanso semanal o ausencia: no hay jornada ordinaria que cumplir.
      nonWorking = worked;
    }

    const overLegalDaily = worked > legalDailyMs;
    if (overLegalDaily) daysOverLegalDaily++;

    ordinaryMs += ordinary;
    overtimeMs += overtime;
    complementaryMs += complementary;
    nonWorkingDayMs += nonWorking;

    return {
      ...d,
      dayKind: kind,
      ordinaryMs: ordinary,
      overtimeMs: overtime,
      complementaryMs: complementary,
      nonWorkingMs: nonWorking,
      overLegalDaily,
    };
  });

  return {
    days: out,
    totals: {
      ordinaryMs,
      overtimeMs,
      complementaryMs,
      nonWorkingDayMs,
      daysOverLegalDaily,
      partTime,
      // Lo que de verdad se ha trabajado, para poder cuadrar con el registro.
      workedMs: ordinaryMs + overtimeMs + complementaryMs + nonWorkingDayMs,
    },
  };
}

/**
 * Estado del tope anual de extraordinarias (art. 35.2 ET: 80 horas al año).
 *
 * Se presenta como aviso, no como veredicto: el tope solo cuenta las abonadas, y
 * la aplicación no sabe cuáles se han compensado con descanso.
 */
export function yearlyCapStatus({ overtimeHoursYear, cap = 80 }) {
  const used = Math.round(overtimeHoursYear * 100) / 100;
  const pct = cap > 0 ? Math.min(100, (used / cap) * 100) : 0;
  return {
    used,
    cap,
    pct,
    remaining: Math.max(0, Math.round((cap - used) * 100) / 100),
    exceeded: cap > 0 && used > cap,
    // Se avisa antes de llegar: enterarse al superarlo no sirve de nada.
    warning: cap > 0 && used >= cap * 0.8 && used <= cap,
  };
}

/**
 * Estado del pacto de horas complementarias (art. 12.5 ET).
 *
 * Solo se pueden hacer si hay pacto ESCRITO y específico, y con el tope que ese
 * pacto fije: 30% de las ordinarias por defecto, hasta el 60% si lo permite el
 * convenio. Sin pacto registrado, cualquier hora por encima de la jornada es una
 * irregularidad que conviene ver antes de que llegue a la nómina.
 *
 * La aplicación no puede saber si el pacto existe en papel; sí puede saber si se
 * ha registrado aquí, y avisar cuando no.
 */
export function complementaryStatus({ ordinaryHours, complementaryHours, agreedPct = null }) {
  const used = Math.round(complementaryHours * 100) / 100;
  const limitPct = agreedPct ?? DEFAULT_COMPLEMENTARY_PCT;
  const limit = Math.round(ordinaryHours * (limitPct / 100) * 100) / 100;

  return {
    used,
    limit,
    limitPct,
    // Sin pacto registrado no hay margen que consumir: cualquier hora sobra.
    agreed: agreedPct !== null,
    pct: limit > 0 ? Math.min(100, (used / limit) * 100) : used > 0 ? 100 : 0,
    remaining: Math.max(0, Math.round((limit - used) * 100) / 100),
    exceeded: used > limit,
    warning: limit > 0 && used >= limit * 0.8 && used <= limit,
    // Lo más grave: horas complementarias sin pacto que las ampare.
    withoutAgreement: agreedPct === null && used > 0,
  };
}
