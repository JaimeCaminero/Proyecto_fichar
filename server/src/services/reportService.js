import PDFDocument from 'pdfkit';
import { computeDay, groupByDay, msToHoursMinutes, msToDecimalHours } from './timeCalc.js';

const TZ = 'Europe/Madrid';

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

/**
 * Construye la estructura de datos del informe de un empleado.
 * Estructura exigida: empresa + trabajador + detalle diario + totales.
 */
export function buildReportData({ org, user, events, month }) {
  const days = groupByDay(events, TZ);
  const dailyRows = [];
  let totalWorkedMs = 0;
  let totalBreakMs = 0;

  for (const [day, dayEvents] of [...days.entries()].sort()) {
    const calc = computeDay(dayEvents);
    totalWorkedMs += calc.workedMs;
    totalBreakMs += calc.breakMs;

    const workPeriods = calc.periods.filter((p) => p.kind === 'work');
    const breakPeriods = calc.periods.filter((p) => p.kind === 'break');

    dailyRows.push({
      date: day,
      entry: workPeriods.length ? fmtTime(workPeriods[0].start) : '—',
      exit: calc.incomplete
        ? 'SIN SALIDA'
        : workPeriods.length
          ? fmtTime(workPeriods[workPeriods.length - 1].end)
          : '—',
      breaks: breakPeriods
        .map((p) => `${fmtTime(p.start)}–${fmtTime(p.end)}`)
        .join(', ') || '—',
      worked: msToHoursMinutes(calc.workedMs),
      workedDecimal: msToDecimalHours(calc.workedMs),
      incomplete: calc.incomplete,
      eventCount: dayEvents.length,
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

/** Genera el CSV del informe (string). */
export function reportToCsv(data) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [];
  lines.push('INFORME DE REGISTRO DE JORNADA');
  lines.push(`Generado;${esc(data.generatedAt)}`);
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
    lines.push(
      [d.date, d.entry, d.exit, d.breaks, d.worked, d.incomplete ? 'Jornada sin cerrar' : '']
        .map(esc)
        .join(';')
    );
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
    .text(`Documento generado: ${fmtTime(data.generatedAt)} — Periodo: ${data.month}`, { align: 'center' });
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
  for (const d of data.days) {
    drawRow([d.date, d.entry, d.exit, d.breaks, d.incomplete ? `${d.worked} (sin cerrar)` : d.worked]);
  }

  doc.moveDown(1);
  doc.font('Helvetica-Bold').fontSize(10);
  doc.text(`TOTAL HORAS ORDINARIAS EFECTIVAS DEL MES: ${data.totals.worked} (${data.totals.workedDecimal} h)`);
  doc.font('Helvetica').text(`Días trabajados: ${data.totals.daysWorked} — Tiempo de descanso total: ${data.totals.break}`);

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
