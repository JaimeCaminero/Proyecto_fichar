import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { startAutoClose } from './services/autoClose.js';

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`API escuchando en http://localhost:${config.port} (${config.isProd ? 'producción' : 'desarrollo'})`);
});

// Cierre de jornadas que nadie cerró. Corre en el servidor y no como cron porque
// tiene que ocurrir aunque nadie tenga la aplicación abierta, que es justo el caso
// del portátil que se cierra un viernes.
const stopAutoClose = startAutoClose();

// Cierre ordenado
async function shutdown(signal) {
  console.log(`Recibida ${signal}, cerrando...`);
  stopAutoClose();
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
