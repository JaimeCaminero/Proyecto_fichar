import PDFDocument from 'pdfkit';
import { dailyBreakdown, dayKeyFn, msToHoursMinutes, msToDecimalHours } from './timeCalc.js';

const TZ = 'Europe/Madrid';
const dayKeyOf = dayKeyFn(TZ);

const TYPE_LABEL = {
  in: 'Entrada',
  pause_start: 'Inicio descanso',
  pause_end: 'Fin descanso',
  out: 'Salida',
};

function fmtTime(date, tz = TZ) {
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(date));
}

/** Fecha y hora completas: un documento para Inspección no puede llevar solo la hora. */
function fmtDateTime(date, tz = TZ) {
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: tz,
    dateStyle: 'long',
    timeStyle: 'medium',
  }).format(new Date(date));
}

/**
 * Hora de un marcaje dentro de una jornada, con «(+1)» si cae en el día civil
 * siguiente al de la entrada (turnos de noche). Sin esta marca, un informe con
 * «Entrada 22:00 / Salida 06:00» resulta ambiguo para quien lo revisa.
 */
function fmtWithinShift(instant, shiftDate) {
  const time = fmtTime(instant);
  return dayKeyOf(instant) === shiftDate ? time : `${time} (+1)`;
}

/**
 * Construye la estructura de datos del informe de un empleado.
 * Estructura exigida: empresa + trabajador + detalle diario + totales.
 */
export function buildReportData({ org, user, events, month }) {
  const dailyRows = [];
  let totalWorkedMs = 0;
  let totalBreakMs = 0;

  for (const calc of dailyBreakdown(events, { timeZone: TZ, month })) {
    totalWorkedMs += calc.workedMs;
    totalBreakMs += calc.breakMs;

    const workPeriods = calc.periods.filter((p) => p.kind === 'work');
    const breakPeriods = calc.periods.filter((p) => p.kind === 'break');
    // La salida es el cierre del último tramo de la jornada, sea trabajo o descanso.
    const lastEnd = calc.periods.length
      ? Math.max(...calc.periods.map((p) => p.end))
      : null;

    dailyRows.push({
      date: calc.date,
      entry: workPeriods.length ? fmtTime(workPeriods[0].start) : '—',
      exit: calc.incomplete
        ? 'SIN SALIDA'
        : lastEnd !== null
          ? fmtWithinShift(lastEnd, calc.date)
          : '—',
      breaks: breakPeriods
        .map((p) => `${fmtTime(p.start)}–${fmtWithinShift(p.end, calc.date)}`)
        .join(', ') || '—',
      worked: msToHoursMinutes(calc.workedMs),
      workedDecimal: msToDecimalHours(calc.workedMs),
      incomplete: calc.incomplete,
      review: calc.review,
      autoClosed: calc.autoClosed,
      eventCount: calc.eventCount,
    });
  }

  return {
    month,
    generatedAt: new Date().toISOString(),
    company: {
      name: org.name,
      legalName: org.legal_name,
      cif: org.cif,
      ccc: org.ccc,
    },
    employee: {
      fullName: user.full_name,
      nifNie: user.nif_nie,
      contractType: user.contract_type,
      weeklyHours: Number(user.weekly_hours),
    },
    days: dailyRows,
    totals: {
      worked: msToHoursMinutes(totalWorkedMs),
      workedDecimal: msToDecimalHours(totalWorkedMs),
      break: msToHoursMinutes(totalBreakMs),
      daysWorked: dailyRows.length,
    },
  };
}

/** Texto de la incidencia de una jornada (vacío si no hay nada que señalar). */
function incidencia(d) {
  if (d.incomplete) return 'Jornada sin cerrar — pendiente de subsanación';
  // Un cierre automático no lo ha registrado nadie: el informe tiene que decirlo
  // en lugar de presentar la jornada como cerrada con normalidad.
  if (d.autoClosed) return 'Salida estimada por el sistema — pendiente de confirmación';
  if (d.review) return 'Marcaje anómalo — revisar';
  return '';
}

/** Genera el CSV del informe (string). */
export function reportToCsv(data) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [];
  lines.push('INFORME DE REGISTRO DE JORNADA');
  lines.push(`Generado;${esc(fmtDateTime(data.generatedAt))}`);
  lines.push('');
  lines.push('EMPRESA');
  lines.push(`Nombre comercial;${esc(data.company.name)}`);
  lines.push(`Razón social;${esc(data.company.legalName)}`);
  lines.push(`CIF;${esc(data.company.cif)}`);
  lines.push(`Código Cuenta Cotización;${esc(data.company.ccc)}`);
  lines.push('');
  lines.push('TRABAJADOR/A');
  lines.push(`Nombre completo;${esc(data.employee.fullName)}`);
  lines.push(`NIF/NIE;${esc(data.employee.nifNie)}`);
  lines.push(`Tipo de contrato;${esc(data.employee.contractType)}`);
  lines.push(`Jornada teórica semanal (h);${data.employee.weeklyHours}`);
  lines.push('');
  lines.push(`DETALLE DIARIO — ${data.month}`);
  lines.push('Fecha;Entrada;Salida;Descansos;Horas efectivas;Incidencia');
  for (const d of data.days) {
    lines.push([d.date, d.entry, d.exit, d.breaks, d.worked, incidencia(d)].map(esc).join(';'));
  }
  lines.push('');
  lines.push(`TOTAL MES;${esc(data.totals.worked)} (${data.totals.workedDecimal} h);;Días trabajados;${data.totals.daysWorked}`);
  return lines.join('\r\n');
}

/** Genera el PDF del informe (devuelve un stream legible). */
export function reportToPdfStream(data) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: {
    Title: `Registro de jornada ${data.employee.fullName} ${data.month}`,
    Author: data.company.legalName,
  }});

  const { width } = doc.page;
  const contentWidth = width - 100;

  // Cabecera
  doc.fontSize(16).font('Helvetica-Bold').text('INFORME DE REGISTRO DE JORNADA', { align: 'center' });
  doc.moveDown(0.3);
  doc.fontSize(9).font('Helvetica').fillColor('#555')
    .text(`Documento generado: ${fmtDateTime(data.generatedAt)} — Periodo: ${data.month}`, { align: 'center' });
  doc.moveDown(1);
  doc.fillColor('#000');

  // Bloque empresa
  doc.fontSize(11).font('Helvetica-Bold').text('DATOS DE LA EMPRESA');
  doc.font('Helvetica').fontSize(10);
  doc.text(`Nombre comercial: ${data.company.name}`);
  doc.text(`Razón social: ${data.company.legalName}`);
  doc.text(`CIF: ${data.company.cif}`);
  doc.text(`Código de Cuenta de Cotización: ${data.company.ccc || '—'}`);
  doc.moveDown(0.8);

  // Bloque trabajador
  doc.fontSize(11).font('Helvetica-Bold').text('DATOS DEL TRABAJADOR/A');
  doc.font('Helvetica').fontSize(10);
  doc.text(`Nombre completo: ${data.employee.fullName}`);
  doc.text(`NIF/NIE: ${data.employee.nifNie}`);
  doc.text(`Tipo de contrato: ${data.employee.contractType}`);
  doc.text(`Jornada teórica: ${data.employee.weeklyHours} h/semana`);
  doc.moveDown(1);

  // Tabla de detalle diario
  doc.fontSize(11).font('Helvetica-Bold').text('DETALLE DIARIO');
  doc.moveDown(0.4);

  const cols = [
    { label: 'Fecha', w: 70 },
    { label: 'Entrada', w: 60 },
    { label: 'Salida', w: 60 },
    { label: 'Descansos', w: contentWidth - 70 - 60 - 60 - 90 },
    { label: 'H. efectivas', w: 90 },
  ];

  const drawRow = (values, bold = false) => {
    const y = doc.y;
    if (y > doc.page.height - 80) doc.addPage();
    let x = 50;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
    values.forEach((v, i) => {
      doc.text(String(v), x + 2, doc.y, { width: cols[i].w - 4, align: i === 4 ? 'right' : 'left' });
      x += cols[i].w;
    });
    const rowBottom = Math.max(doc.y, y + 12);
    doc.moveTo(50, rowBottom + 2).lineTo(50 + contentWidth, rowBottom + 2)
      .strokeColor('#cccccc').lineWidth(0.5).stroke();
    doc.y = rowBottom + 4;
    doc.x = 50;
  };

  drawRow(cols.map((c) => c.label), true);
  if (data.days.length === 0) {
    drawRow(['—', '—', '—', '—', 'Sin registros']);
  }
  for (const d of data.days) {
    const hours = d.incomplete
      ? `${d.worked} (*)`
      : d.autoClosed
        ? `${d.worked} (***)`
        : d.review
          ? `${d.worked} (**)`
          : d.worked;
    drawRow([d.date, d.entry, d.exit, d.breaks, hours]);
  }

  doc.moveDown(1);
  doc.font('Helvetica-Bold').fontSize(10);
  doc.text(`TOTAL HORAS ORDINARIAS EFECTIVAS DEL MES: ${data.totals.worked} (${data.totals.workedDecimal} h)`);
  doc.font('Helvetica').text(`Días trabajados: ${data.totals.daysWorked} — Tiempo de descanso total: ${data.totals.break}`);

  // Notas al pie de la tabla: solo se imprimen las que apliquen a este informe.
  const anyIncomplete = data.days.some((d) => d.incomplete);
  const anyReview = data.days.some((d) => d.review);
  const anyAuto = data.days.some((d) => d.autoClosed);
  const anyOvernight = data.days.some((d) => d.exit.includes('(+1)'));
  if (anyIncomplete || anyReview || anyOvernight || anyAuto) {
    doc.moveDown(0.6);
    doc.fontSize(8).fillColor('#555');
    if (anyOvernight) doc.text('(+1)  La salida se produjo en el día siguiente al de la entrada (turno nocturno).');
    if (anyIncomplete) doc.text('(*)   Jornada sin marcaje de salida: pendiente de subsanación por la empresa.');
    if (anyReview) doc.text('(**)  Marcaje anómalo por su duración: requiere revisión.');
    if (anyAuto) {
      doc.text(
        '(***) La salida no fue registrada por la persona: el sistema cerró la jornada al ' +
        'alcanzar el límite configurado. Dato estimado, pendiente de confirmación o subsanación.'
      );
    }
    doc.fillColor('#000');
  }

  doc.moveDown(2);
  doc.fontSize(7).fillColor('#777').text(
    'Registro generado electrónicamente conforme al art. 34.9 del Estatuto de los Trabajadores y RD-ley 8/2019. ' +
    'Los marcajes se registran con la hora del servidor (UTC) y son inalterables.',
    { align: 'justify' }
  );

  doc.end();
  return doc;
}

export { TYPE_LABEL, fmtTime };
