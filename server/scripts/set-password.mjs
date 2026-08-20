/**
 * Fija la contraseña de una cuenta desde la línea de comandos.
 *
 *   node scripts/set-password.mjs correo@empresa.com "LaContraseñaNueva1"
 *
 * Existe para el caso en que no hay otra salida: el superadministrador de la
 * plataforma es la única cuenta que nadie más puede restablecer, así que si pierde
 * la contraseña y el SMTP no está operativo se queda fuera para siempre. Con acceso
 * al servidor esto lo resuelve.
 *
 * Aplica las mismas reglas que el resto de la aplicación:
 *  - la contraseña pasa por la política (10+ caracteres, con letra y número);
 *  - se guarda con bcrypt de coste 12, nunca en claro;
 *  - se cierran todas las sesiones abiertas de esa persona;
 *  - queda constancia en la auditoría, con el motivo de que se hizo por consola.
 */
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from '../src/db/pool.js';
import { passwordSchema } from '../src/middleware/validate.js';
import { audit } from '../src/services/audit.js';

const BCRYPT_COST = 12;

const [email, password] = process.argv.slice(2);

if (!email || !password) {
  console.error('Uso: node scripts/set-password.mjs <email> <contraseña>');
  process.exit(1);
}

const check = passwordSchema.safeParse(password);
if (!check.success) {
  console.error('La contraseña no cumple la política:');
  for (const issue of check.error.issues) console.error(`  · ${issue.message}`);
  process.exit(1);
}

try {
  const result = await withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT id, org_id, full_name, role, status FROM users WHERE email = $1 FOR UPDATE',
      [email.trim().toLowerCase()]
    );
    const user = rows[0];
    if (!user) throw new Error(`No existe ninguna cuenta con el correo ${email}`);

    const hash = await bcrypt.hash(password, BCRYPT_COST);
    await client.query(
      // Si la cuenta estaba invitada y nunca definió contraseña, queda activa.
      `UPDATE users
          SET password_hash = $1,
              status = CASE WHEN status = 'invited' THEN 'active' ELSE status END,
              updated_at = NOW()
        WHERE id = $2`,
      [hash, user.id]
    );

    const sessions = await client.query(
      `DELETE FROM "session" WHERE (sess->>'userId')::bigint = $1`,
      [user.id]
    );

    await audit(client, {
      orgId: user.org_id,
      actorUserId: user.id,
      targetUserId: user.id,
      action: 'password_reset',
      entity: 'user',
      entityId: user.id,
      reason: 'Contraseña fijada por consola con acceso al servidor',
    });

    return { ...user, sessionsClosed: sessions.rowCount };
  });

  console.log(`Contraseña actualizada para ${result.full_name} <${email}> (${result.role}).`);
  if (result.sessionsClosed > 0) {
    console.log(`Sesiones cerradas: ${result.sessionsClosed}.`);
  }
  if (result.status === 'disabled') {
    console.log('AVISO: la cuenta está deshabilitada, así que todavía no podrá entrar.');
  }
} catch (err) {
  console.error('Error:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
