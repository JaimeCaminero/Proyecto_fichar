import pg from 'pg';
import { config } from '../config.js';

// BIGINT (int8) llega como string por defecto; lo parseamos a número
// (los IDs y contadores de esta aplicación están muy por debajo de 2^53)
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => (v === null ? null : parseInt(v, 10)));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  // La hora SIEMPRE en UTC en la base de datos
  options: '-c timezone=UTC',
});

// Forzar UTC en cada conexión (defensa en profundidad)
pool.on('connect', (client) => {
  client.query("SET timezone TO 'UTC'").catch(() => {});
});

export async function query(text, params) {
  return pool.query(text, params);
}

/** Ejecuta fn(client) dentro de una transacción (BEGIN/COMMIT/ROLLBACK). */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
