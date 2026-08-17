import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { pool } from './pool.js';
import { migrate } from './migrate.js';
import { config } from '../config.js';
import { passwordSchema } from '../middleware/validate.js';
import { isValidCif, isValidNifNie } from '../services/spanishId.js';

const BCRYPT_COST = 12; // >= 10 exigido

/**
 * El seed pasa por la MISMA política que el resto de la aplicación.
 * Sin esto, una contraseña de ejemplo como "1234" creaba una cuenta perfectamente
 * funcional que ninguna otra vía habría aceptado.
 */
function assertPasswordPolicy(label, password) {
  const result = passwordSchema.safeParse(password);
  if (!result.success) {
    throw new Error(
      `La contraseña de ${label} no cumple la política: ` +
        result.error.issues.map((i) => i.message).join('; ')
    );
  }
}

/**
 * El identificador fiscal aparece impreso en los informes para la Inspección, así
 * que el seed no siembra uno inválido: o está bien, o se queda en blanco.
 */
function assertId(label, value, validator) {
  if (value && !validator(value)) {
    throw new Error(`El identificador fiscal de ${label} no es válido: ${value}`);
  }
}

/** Crea o deja como está un usuario. Nunca sobrescribe una contraseña existente. */
async function upsertUser(client, { orgId, email, fullName, nifNie, role, password, weeklyHours }) {
  const existing = await client.query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rowCount > 0) {
    return { id: existing.rows[0].id, created: false };
  }
  assertPasswordPolicy(email, password);
  assertId(email, nifNie, isValidNifNie);
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  const res = await client.query(
    `INSERT INTO users (org_id, email, full_name, nif_nie, role, password_hash, status, weekly_hours)
     VALUES ($1, $2, $3, $4, $5, $6, 'active', COALESCE($7, 40))
     RETURNING id`,
    [orgId, email, fullName, nifNie, role, hash, weeklyHours ?? null]
  );
  return { id: res.rows[0].id, created: true };
}

async function seed() {
  await migrate();

  const client = await pool.connect();
  const summary = [];
  try {
    await client.query('BEGIN');

    // ---------- Organización demo ----------
    assertId(`la organización «${config.seed.orgName}»`, config.seed.orgCif, isValidCif);
    const org = await client.query(
      `INSERT INTO organizations (name, legal_name, cif, ccc)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (cif) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name`,
      [config.seed.orgName, config.seed.orgLegalName, config.seed.orgCif, config.seed.orgCcc]
    );
    const orgId = org.rows[0].id;

    // ---------- Superadministrador de la plataforma (sin organización) ----------
    let superPassword = config.seed.adminPassword;
    let generated = false;
    if (!superPassword) {
      superPassword = randomBytes(12).toString('base64url');
      generated = true;
    }
    const superadmin = await upsertUser(client, {
      orgId: null,
      email: config.seed.adminEmail,
      fullName: config.seed.adminName,
      nifNie: config.seed.adminNif,
      role: 'superadmin',
      password: superPassword,
      weeklyHours: 40,
    });
    summary.push({
      rol: 'Superadmin (plataforma)',
      email: config.seed.adminEmail,
      password: superadmin.created ? (generated ? superPassword : '(SEED_ADMIN_PASSWORD)') : '(sin cambios)',
      created: superadmin.created,
    });

    // ---------- Cuentas demo de la organización ----------
    // Se crean solo si hay contraseñas definidas en el entorno. Así el seed sirve
    // igual para una demo (con las dos cuentas listas) que para un despliegue real
    // (sin cuentas de ejemplo dentro).
    if (config.seed.demo.adminPassword) {
      const demoAdmin = await upsertUser(client, {
        orgId,
        email: config.seed.demo.adminEmail,
        fullName: config.seed.demo.adminName,
        nifNie: config.seed.demo.adminNif,
        role: 'admin',
        password: config.seed.demo.adminPassword,
        weeklyHours: 40,
      });
      summary.push({
        rol: 'Administrador de organización',
        email: config.seed.demo.adminEmail,
        password: demoAdmin.created ? config.seed.demo.adminPassword : '(sin cambios)',
        created: demoAdmin.created,
      });
    }

    if (config.seed.demo.userPassword) {
      const demoUser = await upsertUser(client, {
        orgId,
        email: config.seed.demo.userEmail,
        fullName: config.seed.demo.userName,
        nifNie: config.seed.demo.userNif,
        role: 'employee',
        password: config.seed.demo.userPassword,
        weeklyHours: config.seed.demo.userWeeklyHours,
      });
      summary.push({
        rol: 'Empleado',
        email: config.seed.demo.userEmail,
        password: demoUser.created ? config.seed.demo.userPassword : '(sin cambios)',
        created: demoUser.created,
      });
    }

    await client.query('COMMIT');

    console.log(`\nOrganización: ${org.rows[0].name} (id ${orgId})\n`);
    console.log('Cuentas disponibles:');
    for (const s of summary) {
      console.log(`  · ${s.rol}`);
      console.log(`      email:      ${s.email}`);
      console.log(`      contraseña: ${s.password}`);
    }
    if (summary.some((s) => !s.created)) {
      console.log('\n  (sin cambios) = la cuenta ya existía y no se ha tocado su contraseña.');
    }
    console.log('\nSeed completado.');
    if (config.isProd) {
      console.log(
        'AVISO: estás en producción. Si has creado cuentas demo, bórralas o cámbiales la contraseña.'
      );
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error('Error en seed:', err.message);
    process.exit(1);
  });
