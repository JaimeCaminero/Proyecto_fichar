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

  /**
   * Plazo real de conservación en meses. La ley exige 4 años (48 meses) y el RGPD
   * pide no guardar más de lo necesario; 51 deja un trimestre de margen frente a
   * inspecciones en curso. La base de datos impide por sí misma borrar nada de
   * menos de 48 meses, así que este valor no puede incumplir el mínimo.
   */
  retentionMonths: Math.max(48, parseInt(process.env.RETENTION_MONTHS || '51', 10)),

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
    // Superadministrador de la plataforma (gestiona organizaciones, sin org propia)
    adminEmail: process.env.SEED_ADMIN_EMAIL || 'admin@demo.local',
    adminName: process.env.SEED_ADMIN_NAME || 'Administrador',
    // Vacío por defecto: el antiguo '00000000A' no supera la comprobación del
    // dígito de control (a esos ocho ceros les corresponde la letra T).
    adminNif: process.env.SEED_ADMIN_NIF || '',
    adminPassword: process.env.SEED_ADMIN_PASSWORD || '',

    // Cuentas demo DENTRO de la organización. Solo se crean si hay contraseña
    // definida, para que el mismo seed sirva en un despliegue real sin sembrar
    // cuentas de ejemplo.
    demo: {
      adminEmail: process.env.DEMO_ADMIN_EMAIL || 'admin@clinicademo.es',
      adminName: process.env.DEMO_ADMIN_NAME || 'Lucía Ortega',
      adminNif: process.env.DEMO_ADMIN_NIF || '12345678Z',
      adminPassword: process.env.DEMO_ADMIN_PASSWORD || '',
      userEmail: process.env.DEMO_USER_EMAIL || 'empleado@clinicademo.es',
      userName: process.env.DEMO_USER_NAME || 'Marco Ferrer',
      userNif: process.env.DEMO_USER_NIF || '87654321X',
      userPassword: process.env.DEMO_USER_PASSWORD || '',
      userWeeklyHours: parseFloat(process.env.DEMO_USER_WEEKLY_HOURS || '40'),
    },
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
