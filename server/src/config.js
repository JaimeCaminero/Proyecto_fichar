import 'dotenv/config';

function required(name) {
  const v = process.env[name];
  if (v === undefined || v === '') {
    throw new Error(`Falta la variable de entorno obligatoria: ${name}`);
  }
  return v;
}

function bool(name, def = false) {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: parseInt(process.env.PORT || '3000', 10),
  appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:5173',

  databaseUrl: required('DATABASE_URL'),

  session: {
    secret: required('SESSION_SECRET'),
    ttlHours: parseInt(process.env.SESSION_TTL_HOURS || '8', 10),
    cookieSecure: bool('COOKIE_SECURE', isProd),
  },

  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',

  smtp: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: bool('SMTP_SECURE', false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'Fichaje <no-reply@localhost>',
    devLog: bool('EMAIL_DEV_LOG', !isProd),
  },

  seed: {
    orgName: process.env.SEED_ORG_NAME || 'Clínica Demo',
    orgLegalName: process.env.SEED_ORG_LEGAL_NAME || 'Clínica Demo S.L.',
    orgCif: process.env.SEED_ORG_CIF || 'B00000000',
    orgCcc: process.env.SEED_ORG_CCC || '',
    adminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@demo.local',
    adminName: process.env.SEED_ADMIN_NAME || 'Administrador',
    adminNif: process.env.SEED_ADMIN_NIF || '00000000A',
    adminPassword: process.env.SEED_ADMIN_PASSWORD || '',
  },
};

// Validaciones de seguridad en producción
if (isProd) {
  if (config.session.secret.length < 32) {
    throw new Error('SESSION_SECRET debe tener al menos 32 caracteres en producción');
  }
  // Un placeholder largo pasaría la comprobación de longitud, así que se rechaza
  // explícitamente: es el error de despliegue más fácil de cometer.
  if (/change-?me|changeme|placeholder|secret-?aqui|tu-?secreto/i.test(config.session.secret)) {
    throw new Error(
      'SESSION_SECRET sigue siendo un valor de ejemplo. Genera uno real: ' +
        'node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
    );
  }
  if (!config.session.cookieSecure) {
    throw new Error('COOKIE_SECURE debe ser true en producción (HTTPS)');
  }
  if (!config.smtp.host && !config.smtp.devLog) {
    throw new Error(
      'SMTP_HOST no está configurado: sin SMTP las invitaciones y los restablecimientos ' +
        'de contraseña no llegarían a los usuarios'
    );
  }
}
