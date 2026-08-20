/**
 * Cierre automático de jornadas que nadie ha cerrado.
 *
 * Una jornada abierta cuenta indefinidamente: se detectó un tramo de 52 horas
 * porque alguien olvidó fichar la salida un lunes. Eso no es un registro, es un
 * dato falso en el documento que se entrega a la Inspección.
 *
 * Cómo se resuelve, y por qué así:
 *
 *  · El cierre se inserta con `source='auto'`, un origen distinto de 'web' (lo
 *    fichado por la persona) y de 'correction' (lo declarado por alguien). Un
 *    cierre automático es una ESTIMACIÓN del sistema y el informe tiene que poder
 *    decirlo. Hacerlo pasar por un fichaje real sería afirmar algo que nadie
 *    registró.
 *
 *  · La hora del cierre es `inicio de la jornada + límite`, no el instante en que
 *    corre el barrido. Así el resultado es el mismo se ejecute a las 03:00 o a las
 *    09:00, y no depende de cuándo estuvo encendido el servidor.
 *
 *  · El límite es un tope de seguridad alto (12 h por defecto), NO la jornada
 *    contratada. Cerrar al llegar a la jornada normal recortaría las horas extra
 *    realmente trabajadas, que es el abuso que el art. 34.9 ET quiere evitar.
 *
 *  · La jornada queda marcada como incidencia pendiente de subsanación. El cierre
 *    automático no zanja nada: solo evita que el contador siga corriendo.
 *
 * El barrido corre dentro del propio servidor con un bloqueo de aviso de
 * PostgreSQL, así que con varias instancias detrás de un balanceador solo actúa
 * una y no hace falta montar un cron aparte.
 */
import { pool, withTransaction } from '../db/pool.js';
import { audit } from './audit.js';

/** Identificador del bloqueo de aviso. Cualquier constante sirve; esta es nuestra. */
const LOCK_KEY = 8072026;

/**
 * Jornadas abiertas que ya han superado su límite.
 *
 * El límite se mide desde el INICIO de la jornada, no desde el último marcaje: si
 * alguien entró a las 09:00 e inició un descanso a las 13:00, la jornada lleva
 * abierta desde las 09:00.
 */
const FIND_OPEN_SHIFTS = `
  WITH ultimo AS (
    SELECT DISTINCT ON (user_id) user_id, type, event_time
      FROM clock_events
     ORDER BY user_id, event_time DESC, id DESC
  ),
  abiertas AS (
    SELECT u.user_id,
           (SELECT MAX(c.event_time) FROM clock_events c
             WHERE c.user_id = u.user_id AND c.type = 'out') AS ultima_salida
      FROM ultimo u
     WHERE u.type <> 'out'
  )
  SELECT a.user_id,
         usr.org_id,
         usr.full_name,
         COALESCE(usr.max_shift_hours, org.max_shift_hours) AS limite_horas,
         (SELECT MIN(c.event_time) FROM clock_events c
           WHERE c.user_id = a.user_id
             AND (a.ultima_salida IS NULL OR c.event_time > a.ultima_salida)) AS inicio
    FROM abiertas a
    JOIN users usr         ON usr.id = a.user_id
    JOIN organizations org ON org.id = usr.org_id
   WHERE org.auto_close_enabled
     AND usr.status <> 'disabled'
`;

/**
 * Ejecuta un barrido. Devuelve las jornadas cerradas.
 * @param {{now?: Date}} [opts] `now` solo para las pruebas.
 */
export async function runAutoClose({ now = new Date() } = {}) {
  const cerradas = [];

  // Si otra instancia ya está en ello, esta se retira sin esperar.
  const lock = await pool.query('SELECT pg_try_advisory_lock($1) AS obtenido', [LOCK_KEY]);
  if (!lock.rows[0].obtenido) return cerradas;

  try {
    const { rows } = await pool.query(FIND_OPEN_SHIFTS);

    for (const fila of rows) {
      if (!fila.inicio) continue;
      const limiteMs = Number(fila.limite_horas) * 3600000;
      const cierre = new Date(new Date(fila.inicio).getTime() + limiteMs);

      // Todavía dentro del límite: no se toca.
      if (cierre.getTime() > now.getTime()) continue;

      await withTransaction(async (client) => {
        // Se vuelve a comprobar dentro de la transacción: entre la consulta y este
        // punto la persona puede haber fichado la salida por su cuenta.
        const actual = await client.query(
          `SELECT type FROM clock_events
            WHERE user_id = $1
            ORDER BY event_time DESC, id DESC
            LIMIT 1`,
          [fila.user_id]
        );
        if (actual.rows[0]?.type === 'out') return;

        const insertado = await client.query(
          `INSERT INTO clock_events
             (org_id, user_id, type, event_time, recorded_at, source, user_agent)
           VALUES ($1, $2, 'out', $3, NOW(), 'auto', $4)
           RETURNING id`,
          [
            fila.org_id,
            fila.user_id,
            cierre.toISOString(),
            `cierre automatico: limite de ${fila.limite_horas} h`,
          ]
        );

        await audit(client, {
          orgId: fila.org_id,
          // No hay actor humano: lo hace el sistema. Dejarlo en NULL es más honesto
          // que atribuirlo a alguien que no ha intervenido.
          actorUserId: null,
          targetUserId: fila.user_id,
          action: 'shift_auto_closed',
          entity: 'clock_event',
          entityId: insertado.rows[0].id,
          newValue: {
            inicio: fila.inicio,
            cierre: cierre.toISOString(),
            limiteHoras: Number(fila.limite_horas),
            source: 'auto',
          },
          reason:
            `Jornada abierta más de ${fila.limite_horas} h sin marcaje de salida. ` +
            'Cierre estimado por el sistema: pendiente de subsanación.',
        });

        cerradas.push({
          userId: fila.user_id,
          fullName: fila.full_name,
          inicio: fila.inicio,
          cierre: cierre.toISOString(),
          limiteHoras: Number(fila.limite_horas),
        });
      });
    }
  } finally {
    await pool.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
  }

  return cerradas;
}

/**
 * Arranca el barrido periódico. Devuelve la función para detenerlo.
 *
 * Se ejecuta dentro del servidor y no como cron por una razón práctica: el cierre
 * tiene que ocurrir aunque nadie tenga la aplicación abierta —justo el caso del
 * portátil que se cierra un viernes— y así funciona sin montar nada más en el
 * despliegue.
 */
export function startAutoClose({ intervalMinutes = 5 } = {}) {
  const ejecutar = async () => {
    try {
      const cerradas = await runAutoClose();
      for (const c of cerradas) {
        console.log(
          `[cierre automático] ${c.fullName}: jornada de ${c.inicio} cerrada a ${c.cierre} ` +
            `(límite ${c.limiteHoras} h). Pendiente de subsanación.`
        );
      }
    } catch (err) {
      // Un fallo aquí no debe tumbar el servidor: se registra y se reintenta al
      // siguiente ciclo.
      console.error('[cierre automático] fallo en el barrido:', err.message);
    }
  };

  // Un primer barrido al arrancar recoge lo que quedó abierto mientras el servidor
  // estaba parado.
  const inicial = setTimeout(ejecutar, 10_000);
  const periodico = setInterval(ejecutar, intervalMinutes * 60 * 1000);
  periodico.unref?.();

  return () => {
    clearTimeout(inicial);
    clearInterval(periodico);
  };
}
