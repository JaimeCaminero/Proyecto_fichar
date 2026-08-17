/**
 * Alta manual de una jornada completa.
 *
 * Traduce «el día 14 entré a las 08:00, comí de 14:00 a 15:00 y salí a las 17:00»
 * a la secuencia de marcajes que entiende el registro:
 *
 *     in(08:00) → pause_start(14:00) → pause_end(15:00) → out(17:00)
 *
 * Reglas que NO se relajan:
 *  - Los eventos se insertan con `source='correction'`: son declarados, no
 *    fichados en tiempo real, y se distinguen como tales en toda la aplicación.
 *  - `recorded_at` lo sigue fijando el servidor con NOW(); lo que aporta el
 *    formulario es `event_time`, el instante efectivo.
 *  - Queda una entrada de auditoría con el motivo obligatorio y el detalle de la
 *    jornada completa.
 *  - Nada se actualiza ni se borra: si la jornada estaba mal, se subsana con otra.
 */
import { randomUUID } from 'node:crypto';
import { wallTimeToUtc } from './timeCalc.js';
import { stateFromLastEvent } from './clockState.js';
import { audit } from './audit.js';

const TZ = 'Europe/Madrid';
/** Ninguna jornada legítima llega a esto; más allá es un error de teclado. */
const MAX_JOURNEY_MS = 20 * 60 * 60 * 1000;

export class JourneyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'JourneyError';
    this.statusCode = 400;
  }
}

/**
 * Calcula los instantes UTC de la jornada a partir de horas de pared.
 * Exportada aparte para poder probarla sin base de datos.
 *
 * @param {{date:string, start:string, end:string, breakStart?:string|null, breakEnd?:string|null}} input
 * @returns {{events:Array<{type:string, at:Date}>, workedMs:number, breakMs:number, endsNextDay:boolean}}
 */
export function buildJourney({ date, start, end, breakStart = null, breakEnd = null }) {
  const startAt = wallTimeToUtc(date, start, TZ);
  let endAt = wallTimeToUtc(date, end, TZ);

  // Turno de noche: si la salida no es posterior a la entrada, es del día siguiente.
  const endsNextDay = endAt.getTime() <= startAt.getTime();
  if (endsNextDay) {
    endAt = wallTimeToUtc(nextDay(date), end, TZ);
  }

  const totalMs = endAt.getTime() - startAt.getTime();
  if (totalMs <= 0) {
    throw new JourneyError('La hora de salida debe ser posterior a la de entrada.');
  }
  if (totalMs > MAX_JOURNEY_MS) {
    throw new JourneyError(
      'La jornada supera las 20 horas. Revisa las horas: si de verdad fue así, regístrala en dos tramos.'
    );
  }
  if (endAt.getTime() > Date.now()) {
    throw new JourneyError('No se pueden registrar jornadas en el futuro.');
  }

  const events = [{ type: 'in', at: startAt }];
  let breakMs = 0;

  const wantsBreak = Boolean(breakStart && breakEnd);
  if (wantsBreak) {
    let bStart = wallTimeToUtc(date, breakStart, TZ);
    let bEnd = wallTimeToUtc(date, breakEnd, TZ);
    // En un turno que cruza medianoche la pausa puede caer ya en el día siguiente.
    if (bStart.getTime() < startAt.getTime()) bStart = wallTimeToUtc(nextDay(date), breakStart, TZ);
    if (bEnd.getTime() <= bStart.getTime()) bEnd = wallTimeToUtc(nextDay(date), breakEnd, TZ);

    if (bStart.getTime() <= startAt.getTime() || bEnd.getTime() >= endAt.getTime()) {
      throw new JourneyError('La pausa tiene que quedar dentro de la jornada.');
    }
    breakMs = bEnd.getTime() - bStart.getTime();
    events.push({ type: 'pause_start', at: bStart }, { type: 'pause_end', at: bEnd });
  }

  events.push({ type: 'out', at: endAt });

  return { events, workedMs: totalMs - breakMs, breakMs, endsNextDay };
}

function nextDay(dateStr) {
  const d = new Date(`${dateStr}T12:00:00Z`); // mediodía: inmune a husos y cambios de hora
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Inserta la jornada y su auditoría dentro de una transacción ya abierta.
 *
 * @param {import('pg').PoolClient} client
 * @param {object} p
 * @param {number} p.orgId
 * @param {number} p.targetUserId  a quién pertenece la jornada
 * @param {number} p.actorUserId   quién la está registrando
 * @param {boolean} p.selfService  true si la persona registra su propia jornada
 * @param {object} p.input         { date, start, end, breakStart, breakEnd, reason }
 * @param {object} p.request       { ip, userAgent }
 */
export async function insertJourney(client, {
  orgId,
  targetUserId,
  actorUserId,
  selfService,
  input,
  request = {},
}) {
  const { events, workedMs, breakMs, endsNextDay } = buildJourney(input);
  const batch = randomUUID();

  const from = events[0].at.toISOString();
  const to = events[events.length - 1].at.toISOString();

  // Dos jornadas superpuestas producen un cómputo sin sentido, así que se rechaza.
  // Hacen falta las DOS comprobaciones:
  //  a) marcajes dentro del intervalo nuevo, y
  //  b) que el intervalo nuevo no caiga dentro de una jornada ya abierta.
  // Solo con (a) se colaba una jornada de 09:00 a 13:00 dentro de otra de 08:00 a
  // 17:00: ninguno de sus marcajes cae en la franja nueva.
  const inside = await client.query(
    `SELECT COUNT(*)::int AS n FROM clock_events
      WHERE user_id = $1 AND event_time >= $2 AND event_time <= $3`,
    [targetUserId, from, to]
  );

  const previous = await client.query(
    `SELECT type FROM clock_events
      WHERE user_id = $1 AND event_time < $2
      ORDER BY event_time DESC, id DESC
      LIMIT 1`,
    [targetUserId, from]
  );
  const stateBefore = stateFromLastEvent(previous.rows[0]?.type);

  if (inside.rows[0].n > 0 || stateBefore !== 'out') {
    throw new JourneyError(
      'Ya hay marcajes registrados en ese intervalo, o la jornada anterior quedó abierta. ' +
        'Usa las subsanaciones puntuales para corregirlos marcaje a marcaje.'
    );
  }

  const inserted = [];
  for (const ev of events) {
    const res = await client.query(
      `INSERT INTO clock_events
         (org_id, user_id, type, event_time, recorded_at, source, entry_batch, ip, user_agent)
       VALUES ($1, $2, $3, $4, NOW(), 'correction', $5, $6, $7)
       RETURNING id, type, event_time`,
      [
        orgId,
        targetUserId,
        ev.type,
        ev.at.toISOString(),
        batch,
        request.ip || null,
        (request.userAgent || '').slice(0, 300),
      ]
    );
    inserted.push(res.rows[0]);
  }

  await audit(client, {
    orgId,
    actorUserId,
    targetUserId,
    action: selfService ? 'journey_self_add' : 'journey_add',
    entity: 'clock_event',
    entityId: inserted[0].id,
    newValue: {
      batch,
      date: input.date,
      start: input.start,
      end: input.end,
      endsNextDay,
      breakStart: input.breakStart || null,
      breakEnd: input.breakEnd || null,
      workedMs,
      breakMs,
      eventIds: inserted.map((e) => e.id),
      selfService,
    },
    reason: input.reason,
  });

  return { batch, events: inserted, workedMs, breakMs, endsNextDay };
}
