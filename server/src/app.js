import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

import { config } from './config.js';
import { pool } from './db/pool.js';
import { attachUser } from './middleware/auth.js';
import { csrfProtection } from './middleware/csrf.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { authRouter } from './routes/auth.js';
import { clockRouter } from './routes/clock.js';
import { orgsRouter } from './routes/orgs.js';
import { usersRouter } from './routes/users.js';
import { correctionsRouter } from './routes/corrections.js';
import { reportsRouter } from './routes/reports.js';
import { calendarRouter } from './routes/calendar.js';
import { documentsRouter } from './routes/documents.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();

  // Detrás de proxy (Caddy/Nginx) SOLO en producción. Confiar en X-Forwarded-For
  // cuando no hay proxy delante permitiría falsear la IP en la cabecera y saltarse
  // el rate limiting del login (cada intento parecería venir de una IP distinta).
  if (config.isProd) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Cabeceras de seguridad
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          // Inter se sirve desde nuestro propio origen (client/public/fonts), no
          // desde Google Fonts: la CSP no admite terceros y nuestra información de
          // protección de datos afirma que no hay transferencias internacionales.
          fontSrc: ["'self'"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
    })
  );

  // CORS estricto: solo el origen configurado y con credenciales
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && origin === config.corsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-CSRF-Token');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  // Sesiones en PostgreSQL (httpOnly, SameSite=Strict, Secure en producción)
  const PgSession = connectPgSimple(session);
  app.use(
    session({
      name: 'connect.sid',
      store: new PgSession({ pool, tableName: 'session', createTableIfMissing: false }),
      secret: config.session.secret,
      resave: false,
      saveUninitialized: false,
      rolling: true, // renueva la caducidad con actividad
      cookie: {
        httpOnly: true,
        sameSite: 'strict',
        secure: config.session.cookieSecure,
        maxAge: config.session.ttlHours * 3600 * 1000,
      },
    })
  );

  app.use(attachUser);

  // API
  app.use('/api', apiLimiter);
  app.use('/api', csrfProtection);
  app.use('/api/auth', authRouter);
  app.use('/api/clock', clockRouter);
  app.use('/api/orgs', orgsRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/corrections', correctionsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/calendar', calendarRouter);
  app.use('/api/documents', documentsRouter);

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Recurso no encontrado' }));

  // Frontend estático (build de producción)
  const clientDist = join(__dirname, '..', '..', 'client', 'dist');
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get('*', (req, res) => res.sendFile(join(clientDist, 'index.html')));
  }

  // Manejo centralizado de errores (sin filtrar detalles internos)
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.statusCode || 500;
    if (status >= 500) {
      console.error('Error interno:', err);
      return res.status(500).json({ error: 'Error interno del servidor' });
    }
    res.status(status).json({ error: err.message || 'Error en la solicitud' });
  });

  return app;
}
