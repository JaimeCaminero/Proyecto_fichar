/**
 * Purga de registros que han superado el plazo de conservación.
 *
 *   node src/db/purge.js            → simulación: dice qué borraría, no borra
 *   node src/db/purge.js --apply    → borra de verdad
 *
 * Cumple las dos obligaciones a la vez: la normativa laboral exige conservar el
 * registro de jornada 4 años, y el RGPD no conservarlo más de lo necesario.
 *
 * La red de seguridad no está aquí: está en la base de datos. El trigger de
 * `clock_events` y `audit_logs` rechaza cualquier borrado de una fila de menos de
 * 4 años aunque este script se lo pida. Por eso RETENTION_MONTHS puede ajustarse
 * sin miedo: si alguien lo pone a 12, la base de datos se niega y no se pierde
 * nada.
 */
import { pool, withTransaction } from './pool.js';
import { config } from '../config.js';

const MIN_MONTHS = 48; // 4 años: el mínimo legal

/** Filas más antiguas que el corte, por tabla. */
async function countOlderThan(client, cutoff) {
  const one = async (sql) => Number((await client.query(sql, [cutoff])).rows[0].n);
  return {
    clock_events: await one('SELECT COUNT(*)::int AS n FROM clock_events WHERE event_time < $1'),
    audit_logs: await one('SELECT COUNT(*)::int AS n FROM audit_logs WHERE created_at < $1'),
    invite_tokens: await one('SELECT COUNT(*)::int AS n FROM invite_tokens WHERE created_at < $1'),
    password_resets: await one('SELECT COUNT(*)::int AS n FROM password_resets WHERE created_at < $1'),
  };
}

export async function purge({ apply = false, months = config.retentionMonths } = {}) {
  if (months < MIN_MONTHS) {
    throw new Error(
      `RETENTION_MONTHS=${months} es inferior al mínimo legal de ${MIN_MONTHS} meses (4 años). ` +
        'La base de datos lo rechazaría igualmente.'
    );
  }

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT (NOW() - ($1 || ' months')::interval) AS cutoff`,
      [String(months)]
    );
    const cutoff = rows[0].cutoff;

    const found = await countOlderThan(client, cutoff);
    const total = Object.values(found).reduce((a, b) => a + b, 0);

    if (!apply || total === 0) {
      await client.query(
        `INSERT INTO retention_purges
           (cutoff, retention_months, clock_events, audit_logs, invite_tokens, password_resets, dry_run, note)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7)`,
        [
          cutoff, months,
          found.clock_events, found.audit_logs, found.invite_tokens, found.password_resets,
          total === 0 ? 'Nada que purgar' : 'Simulación (sin --apply)',
        ]
      );
      return { cutoff, applied: false, counts: found, total };
    }

    // Solo dentro de esta transacción se levanta la prohibición de borrar, y solo
    // para las filas que además superen el mínimo que comprueba el trigger.
    await client.query("SET LOCAL fichaje.purge = 'on'");

    // Primero las subsanaciones: apuntan a otros marcajes con ON DELETE RESTRICT,
    // así que si se borrasen a la vez el borrado podría fallar por orden de filas.
    await client.query(
      'DELETE FROM clock_events WHERE event_time < $1 AND corrects_event_id IS NOT NULL',
      [cutoff]
    );
    const events = await client.query('DELETE FROM clock_events WHERE event_time < $1', [cutoff]);
    const audits = await client.query('DELETE FROM audit_logs WHERE created_at < $1', [cutoff]);
    const invites = await client.query('DELETE FROM invite_tokens WHERE created_at < $1', [cutoff]);
    const resets = await client.query('DELETE FROM password_resets WHERE created_at < $1', [cutoff]);

    const counts = {
      // El primer DELETE ya restó filas del total, así que se usa el recuento previo.
      clock_events: found.clock_events,
      audit_logs: audits.rowCount,
      invite_tokens: invites.rowCount,
      password_resets: resets.rowCount,
    };

    await client.query(
      `INSERT INTO retention_purges
         (cutoff, retention_months, clock_events, audit_logs, invite_tokens, password_resets, dry_run, note)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7)`,
      [
        cutoff, months,
        counts.clock_events, counts.audit_logs, counts.invite_tokens, counts.password_resets,
        `Purga aplicada (${events.rowCount} marcajes en el segundo pase)`,
      ]
    );

    return { cutoff, applied: true, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
  });
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain || process.argv[1]?.endsWith('purge.js')) {
  const apply = process.argv.includes('--apply');
  purge({ apply })
    .then((r) => {
      console.log(`Plazo de conservación: ${config.retentionMonths} meses`);
      console.log(`Corte: se ${apply ? 'borra' : 'borraría'} todo lo anterior a ${new Date(r.cutoff).toISOString()}`);
      for (const [table, n] of Object.entries(r.counts)) {
        console.log(`  ${table.padEnd(16)} ${n}`);
      }
      if (!r.applied) {
        console.log(
          r.total === 0
            ? '\nNada que purgar.'
            : '\nSimulación: no se ha borrado nada. Ejecuta con --apply para hacerlo.'
        );
      } else {
        console.log('\nPurga aplicada y anotada en retention_purges.');
      }
      return pool.end();
    })
    .catch((err) => {
      console.error('Error en la purga:', err.message);
      process.exit(1);
    });
}
