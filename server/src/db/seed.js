import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { pool } from './pool.js';
import { migrate } from './migrate.js';
import { config } from '../config.js';

const BCRYPT_COST = 12; // >= 10 exigido

async function seed() {
  await migrate();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Organización demo
    const org = await client.query(
      `INSERT INTO organizations (name, legal_name, cif, ccc)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (cif) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name`,
      [config.seed.orgName, config.seed.orgLegalName, config.seed.orgCif, config.seed.orgCcc]
    );
    const orgId = org.rows[0].id;

    // Superadmin de la aplicación (gestiona organizaciones)
    let password = config.seed.adminPassword;
    let generated = false;
    if (!password) {
      password = randomBytes(12).toString('base64url');
      generated = true;
    }
    const hash = await bcrypt.hash(password, BCRYPT_COST);

    const existing = await client.query('SELECT id FROM users WHERE email = $1', [config.seed.adminEmail]);
    if (existing.rowCount === 0) {
      await client.query(
        `INSERT INTO users (org_id, email, full_name, nif_nie, role, password_hash, status)
         VALUES (NULL, $1, $2, $3, 'superadmin', $4, 'active')`,
        [config.seed.adminEmail, config.seed.adminName, config.seed.adminNif, hash]
      );
      console.log(`Superadmin creado: ${config.seed.adminEmail}`);
      if (generated) {
        console.log(`Contraseña generada (guárdala, solo se muestra una vez): ${password}`);
      } else {
        console.log('Contraseña: la indicada en SEED_ADMIN_PASSWORD');
      }
    } else {
      console.log(`El superadmin ${config.seed.adminEmail} ya existe (no se modifica).`);
    }

    await client.query('COMMIT');
    console.log(`Organización disponible: ${org.rows[0].name} (id ${orgId})`);
    console.log('Seed completado.');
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
