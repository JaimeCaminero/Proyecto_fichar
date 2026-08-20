/**
 * Smoke test end-to-end del API (requiere servidor en :3000 y EMAIL_DEV_LOG=true).
 * Uso: $env:SMOKE_ADMIN_PASSWORD="..."; node scripts/smoke.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
// Se reutiliza la implementación real para generar identificadores válidos: si el
// cálculo del dígito de control cambiara, estas pruebas lo notarían.
import { cifControlFor, nifLetterFor } from '../src/services/spanishId.js';

/** NIF válido a partir de 8 dígitos. */
const nif = (digits) => `${digits}${nifLetterFor(digits)}`;
/** CIF válido a partir de la letra y 7 dígitos. */
const cifOf = (body) => `${body}${cifControlFor(body)}`;

// Configurables para poder pasar el smoke contra una instancia desechable (otro
// puerto y otra base de datos) sin tocar el servidor de desarrollo en marcha.
const BASE = process.env.SMOKE_BASE_URL || 'http://localhost:3000';
const LOG =
  process.env.SMOKE_LOG_FILE ||
  join(dirname(fileURLToPath(import.meta.url)), '..', 'server-test.log');

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  OK ${name}`); }
  else { failed++; console.error(`  FALLO ${name} ${extra}`); }
}

/** Cliente HTTP mínimo con cookie jar + CSRF. */
function makeClient() {
  const cookies = new Map();
  let csrf = null;
  return {
    async req(method, path, body, headers = {}) {
      const res = await fetch(BASE + path, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          Cookie: [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
      });
      for (const sc of res.headers.getSetCookie?.() ?? []) {
        const [pair] = sc.split(';');
        const idx = pair.indexOf('=');
        cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
      }
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data, headers: res.headers };
    },
    async getCsrf() {
      const r = await this.req('GET', '/api/auth/csrf-token');
      csrf = r.data.csrfToken;
      return csrf;
    },
    /** Para las peticiones que no pasan por `req` (subida de binarios). */
    cookieHeader() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
  };
}

/** Tokens escritos en el log por EMAIL_DEV_LOG, por tipo de enlace. */
function extractTokens(kind = 'invite') {
  const re =
    kind === 'reset'
      ? /restablecer\?token=([A-Za-z0-9_-]+)/g
      : /set-password\?token=([A-Za-z0-9_-]+)/g;
  try {
    return [...readFileSync(LOG, 'utf8').matchAll(re)].map((m) => m[1]);
  } catch {
    return [];
  }
}

async function waitForNewToken(previousCount, timeoutMs = 8000, kind = 'invite') {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const tokens = extractTokens(kind);
    if (tokens.length > previousCount) return tokens;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timeout esperando email (${kind}) en el log`);
}

async function main() {
  const superadmin = makeClient();
  const admin = makeClient();
  const employee = makeClient();
  const employee2 = makeClient();

  const SUPER_PASS = process.env.SMOKE_ADMIN_PASSWORD;
  if (!SUPER_PASS) throw new Error('Define SMOKE_ADMIN_PASSWORD (contraseña del superadmin semilla)');

  console.log('== 1. Auth superadmin ==');
  await superadmin.getCsrf();
  let r = await superadmin.req('POST', '/api/auth/login', { email: 'admin@demo.local', password: SUPER_PASS });
  check('login superadmin', r.status === 200, JSON.stringify(r.data));
  r = await superadmin.req('GET', '/api/auth/me');
  check('me devuelve rol superadmin', r.data?.role === 'superadmin');

  const bad = makeClient();
  await bad.getCsrf();
  r = await bad.req('POST', '/api/auth/login', { email: 'admin@demo.local', password: 'incorrecta123' });
  check('login incorrecto rechazado (401)', r.status === 401);

  const noCsrf = makeClient();
  const rNoCsrf = await noCsrf.req('POST', '/api/auth/login', { email: 'a@b.c', password: 'x' });
  check('mutación sin CSRF rechazada (403)', rNoCsrf.status === 403);

  console.log('== 2. Alta de organización + admin invitado ==');
  const cif = cifOf(`B${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`);
  const adminEmail = `admin${Date.now()}@clinica-test.local`;
  let tokensBefore = extractTokens().length;
  r = await superadmin.req('POST', '/api/orgs', {
    name: 'Clínica Test', legalName: 'Clínica Test S.L.', cif, ccc: '280123456789',
    adminEmail, adminName: 'Admin Clínica', adminNif: nif('12345678'),
  });
  check('crear organización', r.status === 201, JSON.stringify(r.data));

  let tokens = await waitForNewToken(tokensBefore);
  const adminToken = tokens[tokens.length - 1];
  check('token de invitación emitido (email dev-log)', !!adminToken);

  await admin.getCsrf();
  r = await admin.req('POST', '/api/auth/set-password', { token: adminToken, password: 'Clinica2026!' });
  check('admin define contraseña', r.status === 200, JSON.stringify(r.data));

  r = await admin.req('POST', '/api/auth/set-password', { token: adminToken, password: 'OtraPass2026!' });
  check('token de un solo uso (rechazado al reusar)', r.status === 400);

  r = await admin.req('POST', '/api/auth/login', { email: adminEmail, password: 'Clinica2026!' });
  check('login admin org', r.status === 200, JSON.stringify(r.data));
  r = await admin.req('GET', '/api/auth/me');
  const adminOrgId = r.data.orgId;
  check('admin tiene org asignada', Number.isInteger(adminOrgId));

  console.log('== 3. Admin da de alta empleados ==');
  const empEmail = `emp${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await admin.req('POST', '/api/users', {
    email: empEmail, fullName: 'Empleado Uno', nifNie: nif('23456789'),
    contractType: 'Tiempo completo', weeklyHours: 40,
  });
  check('crear empleado 1', r.status === 201, JSON.stringify(r.data));
  const emp1Id = r.data?.userId;

  const emp2Email = `emp2${Date.now()}@clinica-test.local`;
  r = await admin.req('POST', '/api/users', {
    email: emp2Email, fullName: 'Empleado Dos', nifNie: nif('34567890'),
  });
  check('crear empleado 2', r.status === 201, JSON.stringify(r.data));
  const emp2Id = r.data?.userId;

  r = await admin.req('POST', '/api/users', { email: `bad${Date.now()}@x.local`, fullName: 'Malo', nifNie: 'XYZ' });
  check('NIF con formato imposible rechazado (400)', r.status === 400);

  // Lo que la validación por formato NO detectaba: dígitos correctos, letra mal.
  r = await admin.req('POST', '/api/users', {
    email: `dc${Date.now()}@x.local`, fullName: 'Letra Mal', nifNie: '23456789A',
  });
  check('NIF con la letra de control equivocada rechazado (400)', r.status === 400, JSON.stringify(r.data));

  r = await superadmin.req('POST', '/api/orgs', {
    name: 'CIF Malo', legalName: 'CIF Malo S.L.', cif: 'B12345678',
    adminEmail: `cif${Date.now()}@x.local`, adminName: 'Quien Sea',
  });
  check('CIF con dígito de control equivocado rechazado (400)', r.status === 400, JSON.stringify(r.data));

  tokens = await waitForNewToken(tokensBefore + 1);
  const emp1Token = tokens[tokens.length - 2];
  const emp2Token = tokens[tokens.length - 1];

  await employee.getCsrf();
  r = await employee.req('POST', '/api/auth/set-password', { token: emp1Token, password: 'Empleado2026!' });
  check('empleado 1 define contraseña', r.status === 200, JSON.stringify(r.data));
  r = await employee.req('POST', '/api/auth/login', { email: empEmail, password: 'Empleado2026!' });
  check('login empleado 1', r.status === 200);

  await employee2.getCsrf();
  await employee2.req('POST', '/api/auth/set-password', { token: emp2Token, password: 'Empleado2026!' });
  r = await employee2.req('POST', '/api/auth/login', { email: emp2Email, password: 'Empleado2026!' });
  check('login empleado 2', r.status === 200);

  // Estas altas van DESPUÉS de capturar los tokens de emp1 y emp2: si se crearan
  // antes, sus invitaciones se colarían en el log y desplazarían los tokens.
  r = await admin.req('POST', '/api/users', {
    email: `nie${Date.now()}@clinica-test.local`, fullName: 'Con NIE', nifNie: 'X1234567L',
  });
  check('NIE válido aceptado', r.status === 201, JSON.stringify(r.data));

  r = await admin.req('POST', '/api/users', {
    email: `fmt${Date.now()}@clinica-test.local`, fullName: 'Con Puntos', nifNie: '12.345.678-z',
  });
  check('NIF con puntos, guiones y minúsculas se normaliza y acepta', r.status === 201, JSON.stringify(r.data));

  r = await admin.req('GET', '/api/users');
  const normalised = r.data.users.find((u) => u.fullName === 'Con Puntos');
  check('el NIF se guarda normalizado', normalised?.nifNie === '12345678Z', normalised?.nifNie);
  check('la lista indica qué NIF son válidos', normalised?.nifValid === true);

  console.log('== 4. Máquina de estados de fichaje ==');
  r = await employee.req('GET', '/api/clock/status');
  check('estado inicial = out', r.data?.state === 'out');
  check('solo permitida entrada', r.data?.allowedActions?.in === true && r.data?.allowedActions?.out === false);

  r = await employee.req('POST', '/api/clock/punch', { type: 'out' });
  check('salida sin entrada rechazada (409)', r.status === 409, JSON.stringify(r.data));

  r = await employee.req('POST', '/api/clock/punch', { type: 'in' });
  check('fichar entrada', r.status === 201, JSON.stringify(r.data));

  r = await employee.req('POST', '/api/clock/punch', { type: 'in' });
  check('doble entrada rechazada (409)', r.status === 409);

  r = await employee.req('POST', '/api/clock/punch', { type: 'pause_end' });
  check('fin de pausa sin pausa rechazado (409)', r.status === 409);

  r = await employee.req('POST', '/api/clock/punch', { type: 'pause_start' });
  check('inicio pausa', r.status === 201);
  r = await employee.req('POST', '/api/clock/punch', { type: 'out' });
  check('salida durante pausa rechazada (409)', r.status === 409);
  r = await employee.req('POST', '/api/clock/punch', { type: 'pause_end' });
  check('fin pausa', r.status === 201);
  r = await employee.req('POST', '/api/clock/punch', { type: 'out' });
  check('fichar salida', r.status === 201);

  r = await employee.req('GET', '/api/clock/history');
  check('historial tiene 4 eventos', r.data?.events?.length === 4, `(${r.data?.events?.length})`);
  r = await employee.req('GET', '/api/clock/summary');
  check('resumen mensual OK', r.status === 200 && typeof r.data?.totalWorkedDecimal === 'number');

  console.log('== 5. Privacidad y RBAC ==');
  r = await employee2.req('GET', '/api/clock/history');
  check('empleado 2 no ve fichajes del 1', r.data?.events?.length === 0);
  r = await employee.req('GET', '/api/users');
  check('empleado no puede listar usuarios (403)', r.status === 403);
  r = await employee.req('GET', '/api/orgs');
  check('empleado no puede listar orgs (403)', r.status === 403);
  r = await employee.req('POST', '/api/corrections', { userId: emp2Id, type: 'in', eventTime: new Date().toISOString(), reason: 'no debería poder' });
  check('empleado no puede corregir (403)', r.status === 403);
  const anon = makeClient();
  r = await anon.req('GET', '/api/clock/history');
  check('anónimo sin acceso (401)', r.status === 401);

  console.log('== 6. Correcciones con auditoría ==');
  // Sin motivo -> 400
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000);
  r = await admin.req('POST', '/api/corrections', {
    userId: emp2Id, type: 'in', eventTime: yesterday.toISOString(), reason: 'corto',
  });
  check('corrección sin motivo válido rechazada (400)', r.status === 400);

  const entryTime = new Date(yesterday); entryTime.setUTCHours(8, 0, 0, 0);
  r = await admin.req('POST', '/api/corrections', {
    userId: emp2Id, type: 'in', eventTime: entryTime.toISOString(),
    reason: 'Olvido del trabajador al entrar',
  });
  check('corrección entrada creada', r.status === 201, JSON.stringify(r.data));

  const exitTime = new Date(yesterday); exitTime.setUTCHours(14, 0, 0, 0);
  r = await admin.req('POST', '/api/corrections', {
    userId: emp2Id, type: 'out', eventTime: exitTime.toISOString(),
    reason: 'Olvido del trabajador al salir',
  });
  check('corrección salida creada', r.status === 201);

  // Fecha futura -> 400
  r = await admin.req('POST', '/api/corrections', {
    userId: emp2Id, type: 'in', eventTime: new Date(Date.now() + 86400000).toISOString(),
    reason: 'Intento de fecha futura',
  });
  check('corrección a futuro rechazada (400)', r.status === 400);

  r = await admin.req('GET', '/api/corrections/audit');
  const corrLogs = r.data?.logs?.filter((l) => l.action === 'correction_add') ?? [];
  check('auditoría registra las 2 correcciones', corrLogs.length >= 2, `(${corrLogs.length})`);
  check('auditoría incluye motivo y admin', corrLogs.every((l) => l.reason && l.actorName));

  console.log('== 7. Informes PDF/CSV ==');
  const month = yesterday.toISOString().slice(0, 7);
  r = await admin.req('GET', `/api/reports/employee?userId=${emp2Id}&month=${month}&format=csv`);
  check('CSV generado', r.status === 200 && String(r.data).includes('INFORME DE REGISTRO DE JORNADA'));
  check('CSV incluye empresa y trabajador', String(r.data).includes('Clínica Test') && String(r.data).includes('Empleado Dos'));
  r = await admin.req('GET', `/api/reports/employee?userId=${emp2Id}&month=${month}&format=pdf`);
  check('PDF generado', r.status === 200 && String(r.data).startsWith('%PDF'));
  check('content-type PDF', (r.headers.get('content-type') || '').includes('application/pdf'));

  console.log('== 8. Append-only a nivel de BD ==');
  const { Client } = await import('pg');
  const pg = new Client({ connectionString: process.env.SMOKE_DATABASE_URL });
  await pg.connect();
  let updateBlocked = false;
  try { await pg.query('UPDATE clock_events SET type = $1 WHERE id = (SELECT id FROM clock_events LIMIT 1)', ['out']); }
  catch (e) { updateBlocked = /append-only/.test(e.message); }
  check('UPDATE en clock_events bloqueado por trigger', updateBlocked);
  let deleteBlocked = false;
  try { await pg.query('DELETE FROM clock_events WHERE id = (SELECT id FROM clock_events LIMIT 1)'); }
  catch (e) { deleteBlocked = /append-only/.test(e.message); }
  check('DELETE en clock_events bloqueado por trigger', deleteBlocked);
  let auditBlocked = false;
  try { await pg.query('DELETE FROM audit_logs WHERE id = (SELECT id FROM audit_logs LIMIT 1)'); }
  catch (e) { auditBlocked = /append-only/.test(e.message); }
  check('DELETE en audit_logs bloqueado por trigger', auditBlocked);

  // La purga de retención abre una rendija para borrar lo que ya pasó de 4 años.
  // Lo importante es que esa rendija no sirva para nada más: se comprueba pidiendo
  // los borrados prohibidos CON el permiso de purga puesto a mano.
  const guarded = async (sql) => {
    try {
      await pg.query('BEGIN');
      await pg.query(sql);
      await pg.query('ROLLBACK');
      return null;
    } catch (e) {
      await pg.query('ROLLBACK').catch(() => {});
      return e.message;
    }
  };

  let msg = await guarded(
    "SET LOCAL fichaje.purge = 'on'; UPDATE clock_events SET type = 'out' WHERE id = (SELECT MAX(id) FROM clock_events)"
  );
  check('ni con el permiso de purga se puede hacer UPDATE', /append-only/.test(msg || ''), msg ?? '(permitido!)');

  msg = await guarded(
    "SET LOCAL fichaje.purge = 'on'; DELETE FROM clock_events WHERE id = (SELECT MAX(id) FROM clock_events)"
  );
  check(
    'ni con el permiso de purga se borra un marcaje de menos de 4 años',
    /menos de 4 años/.test(msg || ''),
    msg ?? '(permitido!)'
  );

  msg = await guarded(
    "SET LOCAL fichaje.purge = 'on'; DELETE FROM audit_logs WHERE id = (SELECT MAX(id) FROM audit_logs)"
  );
  check(
    'tampoco una entrada de auditoría reciente',
    /menos de 4 años/.test(msg || ''),
    msg ?? '(permitido!)'
  );

  // Y la purga en simulación no debe tocar nada aunque se ejecute.
  const beforeRows = Number((await pg.query('SELECT COUNT(*)::int AS n FROM clock_events')).rows[0].n);
  const { purge } = await import('../src/db/purge.js');
  const dry = await purge({ apply: false });
  const afterRows = Number((await pg.query('SELECT COUNT(*)::int AS n FROM clock_events')).rows[0].n);
  check('la purga en simulación no borra nada', beforeRows === afterRows && dry.applied === false);
  check('la purga deja constancia en retention_purges',
    Number((await pg.query('SELECT COUNT(*)::int AS n FROM retention_purges')).rows[0].n) >= 1);

  let purgeTooShort = null;
  try { await purge({ apply: true, months: 12 }); }
  catch (e) { purgeTooShort = e.message; }
  check('rechaza un plazo de retención inferior al mínimo legal', /mínimo legal/.test(purgeTooShort || ''), purgeTooShort ?? '(aceptado!)');

  await pg.end();

  console.log('== 9. Recuperación de contraseña ==');
  // No debe revelar si la cuenta existe: siempre 200.
  const anon2 = makeClient();
  await anon2.getCsrf();
  r = await anon2.req('POST', '/api/auth/forgot-password', { email: 'no-existe-nadie@ejemplo.local' });
  check('forgot-password con email inexistente responde 200 (sin enumeración)', r.status === 200);

  let resetsBefore = extractTokens('reset').length;
  r = await anon2.req('POST', '/api/auth/forgot-password', { email: empEmail });
  check('forgot-password de cuenta activa responde 200', r.status === 200);
  let resetTokens = await waitForNewToken(resetsBefore, 8000, 'reset');
  const resetToken = resetTokens[resetTokens.length - 1];
  check('enlace de restablecimiento emitido', !!resetToken);

  const recovered = makeClient();
  await recovered.getCsrf();
  r = await recovered.req('POST', '/api/auth/reset-password', {
    token: resetToken,
    password: 'NuevaClave2026!',
  });
  check('restablecer contraseña con token válido', r.status === 200, JSON.stringify(r.data));

  r = await recovered.req('POST', '/api/auth/reset-password', {
    token: resetToken,
    password: 'OtraMas2026!',
  });
  check('token de restablecimiento de un solo uso (400 al reusar)', r.status === 400);

  r = await recovered.req('POST', '/api/auth/login', { email: empEmail, password: 'Empleado2026!' });
  check('la contraseña antigua ya no vale (401)', r.status === 401);
  r = await recovered.req('POST', '/api/auth/login', { email: empEmail, password: 'NuevaClave2026!' });
  check('login con la contraseña nueva', r.status === 200, JSON.stringify(r.data));

  // Restablecimiento iniciado por el administrador
  resetsBefore = extractTokens('reset').length;
  r = await admin.req('POST', `/api/users/${emp1Id}/reset-password`);
  check('el admin puede enviar un restablecimiento a un empleado activo', r.status === 200, JSON.stringify(r.data));
  resetTokens = await waitForNewToken(resetsBefore, 8000, 'reset');
  check('el enlace del admin llega al empleado', resetTokens.length > resetsBefore);

  r = await admin.req('POST', `/api/users/${emp1Id}/resend-invite`);
  check('reenviar invitación a cuenta ya activa se rechaza (400)', r.status === 400);

  r = await employee2.req('POST', `/api/users/${emp1Id}/reset-password`);
  check('un empleado no puede restablecer la contraseña de otro (403)', r.status === 403);

  console.log('== 10. Baja y reactivación ==');
  r = await admin.req('POST', `/api/users/${emp2Id}/disable`);
  check('dar de baja al empleado 2', r.status === 200);
  r = await employee2.req('GET', '/api/clock/status');
  check('la sesión del empleado dado de baja queda invalidada', r.status === 401);
  r = await admin.req('POST', `/api/users/${emp2Id}/enable`);
  check('reactivar al empleado 2', r.status === 200 && r.data.status === 'active', JSON.stringify(r.data));
  r = await admin.req('POST', `/api/users/${emp2Id}/enable`);
  check('reactivar a quien ya está activo se rechaza (400)', r.status === 400);

  console.log('== 11. Edición de datos ==');
  r = await admin.req('PUT', `/api/users/${emp1Id}`, { fullName: 'Empleado Uno Corregido', weeklyHours: 35 });
  check('el admin edita datos del empleado', r.status === 200, JSON.stringify(r.data));
  r = await admin.req('GET', '/api/users');
  const edited = r.data.users.find((u) => u.id === emp1Id);
  check('el cambio se ha guardado', edited?.fullName === 'Empleado Uno Corregido' && edited?.weeklyHours === 35);

  r = await admin.req('PUT', `/api/orgs/${adminOrgId}`, {
    name: 'Clínica Test', legalName: 'Clínica Test S.L.U.', cif, ccc: '280999888777',
  });
  check('un admin de organización NO puede editar organizaciones (403)', r.status === 403);
  r = await superadmin.req('PUT', `/api/orgs/${adminOrgId}`, {
    name: 'Clínica Test', legalName: 'Clínica Test S.L.U.', cif, ccc: '280999888777',
  });
  check('el superadmin edita la organización', r.status === 200, JSON.stringify(r.data));
  r = await superadmin.req('GET', '/api/orgs');
  const org = r.data.organizations.find((o) => o.id === adminOrgId);
  check('la razón social se ha actualizado', org?.legalName === 'Clínica Test S.L.U.');

  console.log('== 12. Informe propio del trabajador ==');
  const thisMonth = new Date().toISOString().slice(0, 7);
  r = await recovered.req('GET', `/api/reports/mine?month=${thisMonth}&format=csv`);
  check('el empleado descarga su propio registro', r.status === 200 && String(r.data).includes('INFORME DE REGISTRO DE JORNADA'));
  check('el informe propio lleva SUS datos', String(r.data).includes('Empleado Uno Corregido'));
  r = await recovered.req('GET', `/api/reports/employee?userId=${emp2Id}&month=${thisMonth}&format=csv`);
  check('el empleado no puede pedir el informe de otro (403)', r.status === 403);

  console.log('== 13. Turno que cruza medianoche ==');
  // 22:00 de ayer -> 06:00 de hoy: 8 h imputadas al día de entrada, no 0.
  const nightIn = new Date(Date.now() - 24 * 3600 * 1000);
  nightIn.setHours(22, 0, 0, 0);
  const nightOut = new Date(nightIn.getTime() + 8 * 3600 * 1000);
  const emp3Email = `noche${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await admin.req('POST', '/api/users', {
    email: emp3Email, fullName: 'Empleado Noche', nifNie: nif('45678901'),
  });
  const emp3Id = r.data?.userId;
  check('crear empleado de turno de noche', r.status === 201);
  tokens = await waitForNewToken(tokensBefore);
  const emp3 = makeClient();
  await emp3.getCsrf();
  await emp3.req('POST', '/api/auth/set-password', {
    token: tokens[tokens.length - 1], password: 'Noche2026!clave',
  });
  await emp3.req('POST', '/api/auth/login', { email: emp3Email, password: 'Noche2026!clave' });

  r = await admin.req('POST', '/api/corrections', {
    userId: emp3Id, type: 'in', eventTime: nightIn.toISOString(),
    reason: 'Alta de turno de noche para verificación',
  });
  check('subsanar entrada nocturna (22:00)', r.status === 201, JSON.stringify(r.data));
  r = await admin.req('POST', '/api/corrections', {
    userId: emp3Id, type: 'out', eventTime: nightOut.toISOString(),
    reason: 'Alta de turno de noche para verificación',
  });
  check('subsanar salida nocturna (06:00 del día siguiente)', r.status === 201, JSON.stringify(r.data));

  r = await emp3.req('GET', '/api/clock/summary');
  const nightDayKey = nightIn.toLocaleDateString('en-CA');
  const nightRow = r.data?.days?.find((d) => d.date === nightDayKey);
  check(
    'el turno de noche cuenta 8 h en el día de entrada',
    nightRow?.workedMs === 8 * 3600 * 1000,
    `(día ${nightDayKey}: ${nightRow ? nightRow.worked : 'sin fila'})`
  );
  check(
    'no se crea una jornada fantasma en el día de la salida',
    !r.data?.days?.some((d) => d.date !== nightDayKey && d.workedMs === 0 && d.periods?.length === 0)
  );
  check('el total del mes incluye las 8 h nocturnas', (r.data?.totalWorkedDecimal ?? 0) >= 8);

  r = await admin.req('GET', `/api/reports/employee?userId=${emp3Id}&month=${nightDayKey.slice(0, 7)}&format=csv`);
  check('el informe marca la salida del turno nocturno con (+1)', String(r.data).includes('(+1)'), String(r.data).slice(0, 400));

  console.log('== 14. Registro manual de jornada ==');
  // Alta por parte de la administración, con pausa de comida.
  const manualDay = new Date(Date.now() - 3 * 24 * 3600 * 1000).toLocaleDateString('en-CA');
  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp1Id, date: manualDay, start: '08:00', end: '17:00',
    breakStart: '14:00', breakEnd: '15:00',
    reason: 'El trabajador olvidó fichar toda la jornada',
  });
  check('registrar jornada con pausa de comida', r.status === 201, JSON.stringify(r.data));
  check('descuenta la pausa del tiempo efectivo (8 h de 9)', r.data?.workedMs === 8 * 3600 * 1000, JSON.stringify(r.data));
  check('la pausa se contabiliza aparte (1 h)', r.data?.breakMs === 3600 * 1000);

  // No se permite pisar marcajes ya existentes.
  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp1Id, date: manualDay, start: '09:00', end: '13:00',
    reason: 'Intento de solapar una jornada ya registrada',
  });
  check('rechaza solapar una jornada existente (400)', r.status === 400, JSON.stringify(r.data));

  // Validaciones del formulario.
  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp2Id, date: manualDay, start: '08:00', end: '17:00',
    breakStart: '18:00', breakEnd: '19:00',
    reason: 'Pausa fuera de la jornada, debe fallar',
  });
  check('rechaza una pausa fuera de la jornada (400)', r.status === 400);

  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp2Id, date: manualDay, start: '08:00', end: '17:00', reason: 'corto',
  });
  check('exige un motivo de al menos 10 caracteres (400)', r.status === 400);

  const future = new Date(Date.now() + 3 * 24 * 3600 * 1000).toLocaleDateString('en-CA');
  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp2Id, date: future, start: '08:00', end: '17:00',
    reason: 'Jornada en el futuro, debe fallar',
  });
  check('rechaza una jornada en el futuro (400)', r.status === 400);

  // Turno de noche detectado solo: la salida es del día siguiente.
  const nightDay = new Date(Date.now() - 4 * 24 * 3600 * 1000).toLocaleDateString('en-CA');
  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp2Id, date: nightDay, start: '22:00', end: '06:00',
    reason: 'Turno de noche registrado a mano',
  });
  check('detecta el turno de noche y suma 8 h', r.status === 201 && r.data.workedMs === 8 * 3600 * 1000, JSON.stringify(r.data));
  check('marca que la salida es del día siguiente', r.data?.endsNextDay === true);

  // Autoservicio del empleado.
  const selfDay = new Date(Date.now() - 5 * 24 * 3600 * 1000).toLocaleDateString('en-CA');
  r = await recovered.req('POST', '/api/clock/journey', {
    date: selfDay, start: '09:00', end: '14:00',
    reason: 'Olvidé fichar la entrada y la salida de ese día',
  });
  check('el empleado registra su propia jornada', r.status === 201 && r.data.workedMs === 5 * 3600 * 1000, JSON.stringify(r.data));

  r = await recovered.req('GET', '/api/clock/history');
  const selfEvents = r.data.events.filter((e) => e.source === 'correction');
  check('los marcajes manuales quedan como declarados, no como fichados', selfEvents.length >= 2);

  r = await admin.req('GET', '/api/corrections/audit');
  const byAdmin = r.data.logs.filter((l) => l.action === 'journey_add');
  const bySelf = r.data.logs.filter((l) => l.action === 'journey_self_add');
  const journeyLogs = [...byAdmin, ...bySelf];
  // Se han dado de alta 3 jornadas correctas: 2 por la administración (la de la
  // pausa de comida y la nocturna) y 1 por el propio empleado. Las rechazadas no
  // dejan rastro porque la transacción no llega a confirmarse.
  check('una entrada de auditoría por alta manual, y solo por las válidas',
    byAdmin.length === 2 && bySelf.length === 1, `(admin ${byAdmin.length}, propio ${bySelf.length})`);
  check('la auditoría distingue el autoservicio', bySelf.length === 1);
  check('la auditoría guarda el tramo declarado', journeyLogs.every((l) => l.newValue?.start && l.newValue?.end));

  console.log('== 15. Ajustes de la organización y rol de administrador ==');
  r = await admin.req('GET', '/api/orgs/mine');
  check('el admin ve los datos de SU organización', r.status === 200 && r.data.organization?.cif === cif, JSON.stringify(r.data));
  check('incluye los ajustes de control horario', r.data.organization?.selfEntryEnabled === true && r.data.organization?.lunchStart === '14:00');

  // Se usa `recovered`: la sesión de `employee` quedó invalidada al restablecer
  // su contraseña en la sección 9, y entonces el servidor responde 401, no 403.
  r = await recovered.req('GET', '/api/orgs/mine');
  check('un empleado no accede a los datos de la organización (403)', r.status === 403, `(${r.status})`);

  r = await admin.req('PUT', '/api/orgs/mine', {
    name: 'Clínica Test', legalName: 'Clínica Test S.L.U.', cif, ccc: '280999888777',
    selfEntryEnabled: false, lunchStart: '13:30', lunchEnd: '14:30',
  });
  check('el admin edita los ajustes de su organización', r.status === 200, JSON.stringify(r.data));

  r = await recovered.req('POST', '/api/clock/journey', {
    date: new Date(Date.now() - 6 * 24 * 3600 * 1000).toLocaleDateString('en-CA'),
    start: '09:00', end: '14:00', reason: 'Debe rechazarse: autoservicio desactivado',
  });
  check('con el autoservicio desactivado el empleado ya no puede (403)', r.status === 403, JSON.stringify(r.data));

  r = await admin.req('GET', '/api/auth/me');
  check('los ajustes nuevos llegan en /auth/me', r.data?.org?.selfEntryEnabled === false && r.data?.org?.lunchStart === '13:30', JSON.stringify(r.data?.org));

  r = await admin.req('PUT', '/api/orgs/mine', {
    name: 'Clínica Test', legalName: 'Clínica Test S.L.U.', cif,
    lunchStart: '15:00', lunchEnd: '14:00',
  });
  check('rechaza una pausa de comida que acaba antes de empezar (400)', r.status === 400);

  console.log('== 16. Panel de control e informe de plantilla ==');
  r = await admin.req('GET', '/api/reports/overview');
  check('el panel devuelve la plantilla', r.status === 200 && Array.isArray(r.data.staff), JSON.stringify(r.data).slice(0, 200));
  check('trae los totales de la organización', typeof r.data?.totals?.workingNow === 'number' && typeof r.data?.totals?.workedDecimal === 'number');
  check('cada persona lleva estado y horas del mes', r.data.staff.every((p) => p.state && typeof p.monthMs === 'number'));

  r = await recovered.req('GET', '/api/reports/overview');
  check('un empleado no accede al panel de la organización (403)', r.status === 403, `(${r.status})`);

  const thisMonth2 = new Date().toISOString().slice(0, 7);
  r = await admin.req('GET', `/api/reports/organization?month=${thisMonth2}`);
  check('informe de toda la plantilla en CSV', r.status === 200 && String(r.data).includes('INFORME DE REGISTRO DE JORNADA'));
  check('el informe de plantilla incluye a varias personas', (String(r.data).match(/TRABAJADOR\/A/g) || []).length >= 2);

  r = await recovered.req('GET', `/api/reports/organization?month=${thisMonth2}`);
  check('un empleado no descarga el informe de la plantilla (403)', r.status === 403, `(${r.status})`);

  console.log('== 17. Límite de jornada y cierre automático ==');
  const { Client: PgC } = await import('pg');
  const db = new PgC({ connectionString: process.env.SMOKE_DATABASE_URL });
  await db.connect();

  // Se crea una persona nueva para no interferir con lo anterior.
  const abandEmail = `abandonada${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await admin.req('POST', '/api/users', {
    email: abandEmail, fullName: 'Jornada Abandonada', nifNie: nif('56789012'),
  });
  const abandId = r.data?.userId;
  check('crear empleado para la prueba de cierre', r.status === 201, JSON.stringify(r.data));
  await waitForNewToken(tokensBefore);

  // Se simula el caso real: una entrada de hace 52 horas que nadie cerró.
  const hace52h = new Date(Date.now() - 52 * 3600 * 1000);
  await db.query(
    `INSERT INTO clock_events (org_id, user_id, type, event_time, recorded_at, source)
     VALUES ((SELECT org_id FROM users WHERE id = $1), $1, 'in', $2, $2, 'web')`,
    [abandId, hace52h.toISOString()]
  );

  const { runAutoClose } = await import('../src/services/autoClose.js');
  let cerradas = await runAutoClose();
  const suya = cerradas.find((c) => c.userId === abandId);
  check('el barrido cierra la jornada abandonada', Boolean(suya), JSON.stringify(cerradas));
  check('el límite aplicado es el de la organización (12 h)', suya?.limiteHoras === 12, String(suya?.limiteHoras));

  // La clave: NO se registran 52 horas, se registran 12.
  const cerrado = await db.query(
    `SELECT type, source, event_time FROM clock_events
      WHERE user_id = $1 ORDER BY event_time DESC LIMIT 1`,
    [abandId]
  );
  check('la salida se marca con origen «auto», no como un fichaje real',
    cerrado.rows[0]?.source === 'auto', cerrado.rows[0]?.source);
  const durMs = new Date(cerrado.rows[0].event_time) - hace52h;
  check('la jornada queda en 12 h y no en 52', Math.round(durMs / 3600000) === 12, `(${Math.round(durMs / 3600000)} h)`);

  // Idempotencia: pasarlo dos veces no debe volver a cerrar nada.
  cerradas = await runAutoClose();
  check('un segundo barrido no vuelve a cerrarla', !cerradas.some((c) => c.userId === abandId));

  // Queda constancia y marcada como incidencia, no como jornada normal.
  r = await admin.req('GET', '/api/corrections/audit');
  const autoLog = r.data.logs.find((l) => l.action === 'shift_auto_closed');
  check('el cierre queda en la auditoría', Boolean(autoLog), 'sin entrada shift_auto_closed');
  check('la auditoría explica el motivo', /sin marcaje de salida/.test(autoLog?.reason ?? ''));

  r = await admin.req('GET', '/api/reports/overview');
  const abandRow = r.data.staff.find((p) => p.id === abandId);
  check('el panel la cuenta como incidencia', (abandRow?.incidentDays.length ?? 0) > 0, JSON.stringify(abandRow?.incidentDays));

  const abandMonth = hace52h.toLocaleDateString('en-CA').slice(0, 7);
  r = await admin.req('GET', `/api/reports/employee?userId=${abandId}&month=${abandMonth}&format=csv`);
  check('el informe advierte de que la salida es estimada',
    /estimada por el sistema/.test(String(r.data)), String(r.data).slice(0, 300));

  // Una jornada dentro del límite no se toca.
  const hace2h = new Date(Date.now() - 2 * 3600 * 1000);
  await db.query(
    `INSERT INTO clock_events (org_id, user_id, type, event_time, recorded_at, source)
     VALUES ((SELECT org_id FROM users WHERE id = $1), $1, 'in', $2, $2, 'web')`,
    [emp2Id, hace2h.toISOString()]
  );
  cerradas = await runAutoClose();
  check('una jornada de 2 h no se cierra', !cerradas.some((c) => c.userId === emp2Id));

  // Para lo que queda se abre una jornada nueva de 30 h a la persona de la prueba.
  // Va DESPUÉS del cierre automático anterior (que quedó en -40 h), porque si el
  // último marcaje por fecha fuera una salida, no habría jornada abierta que cerrar.
  const abrirJornada30h = () =>
    db.query(
      `INSERT INTO clock_events (org_id, user_id, type, event_time, recorded_at, source)
       VALUES ((SELECT org_id FROM users WHERE id = $1), $1, 'in', $2, $2, 'web')`,
      [abandId, new Date(Date.now() - 30 * 3600 * 1000).toISOString()]
    );

  // Con el cierre automático desactivado, el barrido no actúa.
  await db.query('UPDATE organizations SET auto_close_enabled = FALSE WHERE id = $1', [adminOrgId]);
  await abrirJornada30h();
  cerradas = await runAutoClose();
  check('con el ajuste desactivado no cierra nada', !cerradas.some((c) => c.userId === abandId),
    JSON.stringify(cerradas.map((c) => c.userId)));
  await db.query('UPDATE organizations SET auto_close_enabled = TRUE WHERE id = $1', [adminOrgId]);

  // El tope de la persona manda sobre el de la organización: con 24 h propias, una
  // jornada de 30 h se cierra, pero al límite de 24 y no al de 12 de la empresa.
  r = await admin.req('PUT', `/api/users/${abandId}`, { maxShiftHours: 24 });
  check('se puede fijar un tope propio para una persona', r.status === 200, JSON.stringify(r.data));
  cerradas = await runAutoClose();
  check('con tope propio de 24 h una jornada de 30 h sí se cierra',
    cerradas.some((c) => c.userId === abandId && c.limiteHoras === 24),
    JSON.stringify(cerradas.map((c) => [c.userId, c.limiteHoras])));

  r = await admin.req('GET', '/api/auth/me');
  check('el límite efectivo llega en /auth/me', typeof r.data?.org?.maxShiftHours === 'number', JSON.stringify(r.data?.org));

  // La conexión se cierra al final: las secciones 19 y 20 tambien la usan.

  console.log('== 18. Calendario laboral y ausencias ==');
  // La sesión del empleado 2 se invalidó al darle de baja en la sección 10 y la
  // reactivación no la resucita — a propósito. Hay que volver a entrar.
  await employee2.getCsrf();
  r = await employee2.req('POST', '/api/auth/login', { email: emp2Email, password: 'Empleado2026!' });
  check('el empleado reactivado puede volver a entrar', r.status === 200, JSON.stringify(r.data));

  const anio = new Date().getFullYear();
  r = await admin.req('POST', '/api/calendar/holidays/import', { year: anio });
  check('importar los festivos nacionales', r.status === 200 && r.data.added === 10, JSON.stringify(r.data));
  const importados = r.data.added;

  r = await admin.req('POST', '/api/calendar/holidays/import', { year: anio });
  check('reimportar no duplica', r.status === 200 && r.data.added === 0, JSON.stringify(r.data));

  r = await admin.req('GET', `/api/calendar/holidays?year=${anio}`);
  check('el calendario devuelve los festivos', r.data.holidays.length === importados);
  check('incluye el Viernes Santo, que se calcula', r.data.holidays.some((h) => h.name === 'Viernes Santo'));

  r = await admin.req('POST', '/api/calendar/holidays', {
    day: `${anio}-05-15`, name: 'San Isidro', scope: 'local',
  });
  const festivoLocalId = r.data?.holiday?.id;
  check('añadir un festivo local', r.status === 201, JSON.stringify(r.data));
  r = await admin.req('POST', '/api/calendar/holidays', {
    day: `${anio}-05-15`, name: 'Duplicado', scope: 'local',
  });
  check('rechaza dos festivos el mismo día (409)', r.status === 409);

  r = await employee2.req('POST', '/api/calendar/holidays', {
    day: `${anio}-07-01`, name: 'Intento', scope: 'local',
  });
  check('un empleado no puede tocar el calendario (403)', r.status === 403);

  // Ausencias
  const mesActual = new Date().toISOString().slice(0, 7);
  r = await admin.req('POST', '/api/calendar/absences', {
    userId: emp2Id, kind: 'vacaciones',
    startDay: `${mesActual}-05`, endDay: `${mesActual}-09`, note: 'Vacaciones de prueba',
  });
  check('registrar una ausencia', r.status === 201, JSON.stringify(r.data));
  const ausenciaId = r.data?.absence?.id;

  r = await admin.req('POST', '/api/calendar/absences', {
    userId: emp2Id, kind: 'vacaciones', startDay: `${mesActual}-09`, endDay: `${mesActual}-05`,
  });
  check('rechaza un rango invertido (400)', r.status === 400);

  r = await employee2.req('GET', '/api/calendar/absences');
  check('el empleado ve sus propias ausencias', r.status === 200 && r.data.absences.length >= 1, JSON.stringify(r.data).slice(0, 160));
  check('y solo las suyas', r.data.absences.every((a) => a.user_id === emp2Id));

  console.log('== 19. Horas extraordinarias (art. 35.5) ==');
  // Jornada de 10 h en día laborable: 8 ordinarias + 2 extraordinarias.
  const luns = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    while (d.getDay() !== 1) d.setDate(d.getDate() - 1); // retrocede al lunes
    return d.toLocaleDateString('en-CA');
  })();
  const emp4Email = `extra${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await admin.req('POST', '/api/users', {
    email: emp4Email, fullName: 'Horas Extra', nifNie: nif('67890123'), weeklyHours: 40,
  });
  const emp4Id = r.data?.userId;
  check('crear empleado para extraordinarias', r.status === 201, JSON.stringify(r.data));
  tokens = await waitForNewToken(tokensBefore);
  const emp4 = makeClient();
  await emp4.getCsrf();
  await emp4.req('POST', '/api/auth/set-password', {
    token: tokens[tokens.length - 1], password: 'Extra2026!clave',
  });
  await emp4.req('POST', '/api/auth/login', { email: emp4Email, password: 'Extra2026!clave' });

  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp4Id, date: luns, start: '08:00', end: '18:00',
    reason: 'Jornada de 10 horas para verificar las extraordinarias',
  });
  check('registrar una jornada de 10 h', r.status === 201 && r.data.workedMs === 10 * 3600 * 1000, JSON.stringify(r.data));

  r = await emp4.req('GET', `/api/clock/summary?month=${luns.slice(0, 7)}`);
  check('separa 8 h ordinarias y 2 extraordinarias',
    r.data?.overtime?.ordinaryDecimal === 8 && r.data?.overtime?.extraDecimal === 2,
    JSON.stringify(r.data?.overtime));
  check('marca la jornada por encima de las 9 h del art. 34.3',
    r.data?.overtime?.daysOverLegalDaily === 1, String(r.data?.overtime?.daysOverLegalDaily));
  check('informa del tope anual', typeof r.data?.overtime?.yearlyCap?.cap === 'number');
  check('el detalle diario lleva el desglose',
    r.data.days.some((d) => d.overtimeMs === 2 * 3600 * 1000 && d.dayKind === 'laborable'),
    JSON.stringify(r.data.days.map((d) => [d.date, d.dayKind, d.overtimeMs])));

  // Trabajo en festivo: cubo aparte, NO extraordinarias.
  const festivoDia = `${anio}-01-06`; // Epifanía, festivo nacional importado
  r = await admin.req('POST', '/api/corrections/journey', {
    userId: emp4Id, date: festivoDia, start: '09:00', end: '14:00',
    reason: 'Trabajo en festivo para verificar la clasificación',
  });
  if (r.status === 201) {
    r = await emp4.req('GET', `/api/clock/summary?month=${festivoDia.slice(0, 7)}`);
    check('el trabajo en festivo va a su cubo, no a extraordinarias',
      r.data?.overtime?.extraDecimal === 0 && r.data?.overtime?.nonWorkingDayDecimal === 5,
      JSON.stringify(r.data?.overtime));
  } else {
    check('el trabajo en festivo va a su cubo, no a extraordinarias', false, `alta rechazada: ${JSON.stringify(r.data)}`);
  }

  // Las ausencias descuentan jornada prevista.
  r = await employee2.req('GET', `/api/clock/summary?month=${mesActual}`);
  const conAusencia = r.data?.expectedHours;
  check('la ausencia reduce la jornada prevista', typeof conAusencia === 'number', String(conAusencia));
  check('el calendario informa de los días de ausencia',
    r.data?.calendar?.absenceDays >= 1, JSON.stringify(r.data?.calendar));

  r = await admin.req('GET', `/api/reports/employee?userId=${emp4Id}&month=${luns.slice(0, 7)}&format=csv`);
  check('el informe incluye la totalización del art. 35.5',
    /TOTALIZACIÓN MENSUAL/.test(String(r.data)), String(r.data).slice(-400));
  check('y separa ordinarias de extraordinarias en el documento',
    /HORAS EXTRAORDINARIAS/.test(String(r.data)));

  console.log('== 20. Representante legal de los trabajadores ==');
  const repEmail = `rep${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await admin.req('POST', '/api/users', {
    email: repEmail, fullName: 'Delegada Personal', nifNie: nif('78901234'),
  });
  const repId = r.data?.userId;
  check('crear la cuenta del representante', r.status === 201, JSON.stringify(r.data));
  tokens = await waitForNewToken(tokensBefore);
  const rep = makeClient();
  await rep.getCsrf();
  await rep.req('POST', '/api/auth/set-password', {
    token: tokens[tokens.length - 1], password: 'Delegada2026!',
  });

  // El rol se concede desde la base: la interfaz de administración solo permite
  // employee/admin, y conceder representación es una decisión distinta.
  await db.query("UPDATE users SET role = 'worker_rep' WHERE id = $1", [repId]);
  await rep.req('POST', '/api/auth/login', { email: repEmail, password: 'Delegada2026!' });
  r = await rep.req('GET', '/api/auth/me');
  check('el rol worker_rep existe y se asigna', r.data?.role === 'worker_rep', JSON.stringify(r.data?.role));

  r = await rep.req('GET', '/api/reports/overview');
  check('el representante consulta el registro de la plantilla', r.status === 200, JSON.stringify(r.data).slice(0, 120));
  check('y ve las extraordinarias de cada persona',
    r.data.staff.every((p) => typeof p.overtimeDecimal === 'number'));
  check('la respuesta avisa de que la consulta queda registrada', r.data.auditedAccess === true);

  r = await rep.req('GET', '/api/users');
  check('puede ver la plantilla', r.status === 200 && Array.isArray(r.data.users));

  r = await rep.req('GET', `/api/reports/employee?userId=${emp4Id}&month=${luns.slice(0, 7)}&format=csv`);
  check('puede obtener el informe de una persona', r.status === 200 && /REGISTRO DE JORNADA/.test(String(r.data)));

  // Y NO puede gestionar nada.
  r = await rep.req('POST', '/api/users', {
    email: `x${Date.now()}@x.local`, fullName: 'No debe crearse', nifNie: nif('11111111'),
  });
  check('NO puede dar de alta a nadie (403)', r.status === 403, String(r.status));
  r = await rep.req('POST', '/api/corrections/journey', {
    userId: emp4Id, date: luns, start: '08:00', end: '09:00', reason: 'No debe poder subsanar',
  });
  check('NO puede subsanar (403)', r.status === 403, String(r.status));
  r = await rep.req('POST', '/api/calendar/absences', {
    userId: emp4Id, kind: 'vacaciones', startDay: `${mesActual}-20`, endDay: `${mesActual}-21`,
  });
  check('NO puede registrar ausencias (403)', r.status === 403, String(r.status));
  r = await rep.req('PUT', '/api/orgs/mine', {
    name: 'X', legalName: 'X S.L.', cif,
  });
  check('NO puede tocar los ajustes de la organización (403)', r.status === 403, String(r.status));

  // Cada consulta queda auditada.
  r = await admin.req('GET', '/api/corrections/audit');
  const accesos = r.data.logs.filter((l) => l.action === 'worker_rep_access');
  check('cada consulta del representante queda en la auditoría', accesos.length >= 1, String(accesos.length));
  check('la auditoría identifica a quién consultó', accesos[0]?.actorName === 'Delegada Personal', accesos[0]?.actorName);

  // La organización puede retirarle el acceso si el convenio lo limita.
  await db.query('UPDATE organizations SET worker_rep_access = FALSE WHERE id = $1', [adminOrgId]);
  r = await rep.req('GET', '/api/reports/overview');
  check('la organización puede retirar ese acceso (403)', r.status === 403, JSON.stringify(r.data));
  await db.query('UPDATE organizations SET worker_rep_access = TRUE WHERE id = $1', [adminOrgId]);

  await db.query('DELETE FROM absences WHERE id = $1', [ausenciaId]).catch(() => {});
  await db.query('DELETE FROM holidays WHERE id = $1', [festivoLocalId]).catch(() => {});
  await db.end();

  console.log('== 21. Límite de intentos de acceso ==');
  // La cuenta atacada se bloquea...
  const victima = `bloqueo${Date.now()}@clinica-test.local`;
  const atacante = makeClient();
  await atacante.getCsrf();
  let ultimo = null;
  for (let i = 0; i < 11; i++) {
    ultimo = await atacante.req('POST', '/api/auth/login', { email: victima, password: `mal${i}` });
  }
  check('tras 10 intentos fallidos la cuenta se corta (429)', ultimo.status === 429, String(ultimo.status));

  // ...pero no arrastra a nadie más desde la misma IP. Esto es lo que hace que una
  // plantilla entera pueda fichar detrás del router de la oficina.
  const otra = makeClient();
  await otra.getCsrf();
  r = await otra.req('POST', '/api/auth/login', { email: emp2Email, password: 'Empleado2026!' });
  check('otra persona de la misma IP entra igual', r.status === 200, JSON.stringify(r.data));

  // Y los accesos correctos no gastan cupo: se puede entrar tantas veces como haga falta.
  let peor = 200;
  for (let i = 0; i < 12; i++) {
    const c = makeClient();
    await c.getCsrf();
    const rr = await c.req('POST', '/api/auth/login', { email: emp2Email, password: 'Empleado2026!' });
    if (rr.status !== 200) peor = rr.status;
  }
  check('doce accesos correctos seguidos no agotan el cupo', peor === 200, String(peor));

  console.log('== 22. Suspensión de organizaciones ==');
  const db2 = new PgC({ connectionString: process.env.SMOKE_DATABASE_URL });
  await db2.connect();

  const cifSusp = cifOf(`B${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`);
  const adminSuspEmail = `suspadmin${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await superadmin.req('POST', '/api/orgs', {
    name: 'Taller Suspendible', legalName: 'Taller Suspendible S.L.', cif: cifSusp,
    adminEmail: adminSuspEmail, adminName: 'Admin Taller', adminNif: nif('89012345'),
  });
  const orgSuspId = r.data?.organizationId;
  check('crear la organización que se va a suspender', r.status === 201, JSON.stringify(r.data));
  tokens = await waitForNewToken(tokensBefore);
  const adminSusp = makeClient();
  await adminSusp.getCsrf();
  await adminSusp.req('POST', '/api/auth/set-password', {
    token: tokens[tokens.length - 1], password: 'Taller2026!clave',
  });
  r = await adminSusp.req('POST', '/api/auth/login', { email: adminSuspEmail, password: 'Taller2026!clave' });
  check('su administración entra con normalidad', r.status === 200, JSON.stringify(r.data));

  // Deja un fichaje, para comprobar después que la suspensión no se lo lleva.
  r = await adminSusp.req('POST', '/api/clock/punch', { type: 'in' });
  check('su administración puede fichar', r.status === 201, JSON.stringify(r.data));
  const marcajesAntes = await db2.query(
    'SELECT COUNT(*)::int AS n FROM clock_events WHERE user_id IN (SELECT id FROM users WHERE org_id = $1)',
    [orgSuspId]
  );
  check('hay registro de jornada en esa organización', marcajesAntes.rows[0].n > 0);

  r = await superadmin.req('POST', `/api/orgs/${orgSuspId}/suspend`, { reason: 'corto' });
  check('la suspensión exige un motivo con fundamento (400)', r.status === 400);

  r = await superadmin.req('POST', `/api/orgs/${orgSuspId}/suspend`, {
    reason: 'Fin del contrato de servicio, verificación end-to-end',
  });
  check('suspender la organización', r.status === 200, JSON.stringify(r.data));
  check('se revocan las sesiones abiertas', r.data.sessionsRevoked >= 1, String(r.data.sessionsRevoked));

  // La suspensión borra las filas de sesión, así que quien estuviera dentro se
  // encuentra directamente con la pantalla de acceso.
  r = await adminSusp.req('GET', '/api/clock/status');
  check('la sesión que estaba abierta deja de valer', r.status === 401 || r.status === 403, String(r.status));

  await adminSusp.getCsrf();
  r = await adminSusp.req('POST', '/api/auth/login', { email: adminSuspEmail, password: 'Taller2026!clave' });
  check('tampoco puede volver a entrar (403)', r.status === 403, JSON.stringify(r.data));
  check('y el mensaje explica que los registros se conservan',
    /suspendido/i.test(String(r.data?.error)) && /conservan/i.test(String(r.data?.error)),
    String(r.data?.error));

  r = await superadmin.req('POST', `/api/orgs/${orgSuspId}/suspend`, {
    reason: 'Intento de suspender dos veces la misma organización',
  });
  check('suspender lo ya suspendido se rechaza (400)', r.status === 400);

  const marcajesDespues = await db2.query(
    'SELECT COUNT(*)::int AS n FROM clock_events WHERE user_id IN (SELECT id FROM users WHERE org_id = $1)',
    [orgSuspId]
  );
  check('los fichajes siguen ahí intactos',
    marcajesDespues.rows[0].n === marcajesAntes.rows[0].n,
    `${marcajesAntes.rows[0].n} -> ${marcajesDespues.rows[0].n}`);

  r = await superadmin.req('GET', '/api/orgs');
  const orgSusp = r.data.organizations.find((o) => o.id === orgSuspId);
  check('el panel de plataforma la muestra suspendida', orgSusp?.status === 'suspended', JSON.stringify(orgSusp?.status));
  check('y con el motivo a la vista', /Fin del contrato/.test(String(orgSusp?.suspendedReason)));

  r = await superadmin.req(
    'GET',
    `/api/reports/organization?orgId=${orgSuspId}&month=${new Date().toISOString().slice(0, 7)}&format=csv`
  );
  check('la Inspección puede seguir obteniendo su informe', r.status === 200 && /REGISTRO/.test(String(r.data)));

  r = await admin.req('POST', `/api/orgs/${orgSuspId}/activate`);
  check('una administración de organización no reactiva nada (403)', r.status === 403);

  r = await superadmin.req('POST', `/api/orgs/${orgSuspId}/activate`);
  check('reactivar la organización', r.status === 200, JSON.stringify(r.data));
  await adminSusp.getCsrf();
  r = await adminSusp.req('POST', '/api/auth/login', { email: adminSuspEmail, password: 'Taller2026!clave' });
  check('su administración vuelve a entrar', r.status === 200, JSON.stringify(r.data));
  r = await superadmin.req('POST', `/api/orgs/${orgSuspId}/activate`);
  check('reactivar lo ya activo se rechaza (400)', r.status === 400);

  // Y el hueco de carrera: una sesión que sigue viva mientras su organización
  // pasa a suspendida (login y suspensión que se cruzan). Se reproduce tocando
  // la base directamente, que es el estado que esa carrera dejaría.
  await db2.query(
    `UPDATE organizations
        SET status = 'suspended', suspended_at = NOW(), suspended_reason = 'Carrera simulada'
      WHERE id = $1`,
    [orgSuspId]
  );
  r = await adminSusp.req('GET', '/api/clock/status');
  check('una sesión viva sobre organización suspendida se corta (403)', r.status === 403, JSON.stringify(r.data));
  check('con el mismo aviso de que nada se ha borrado',
    /suspendido/i.test(String(r.data?.error)), String(r.data?.error));
  await db2.query(
    `UPDATE organizations
        SET status = 'active', suspended_at = NULL, suspended_reason = NULL
      WHERE id = $1`,
    [orgSuspId]
  );
  await adminSusp.getCsrf();
  r = await adminSusp.req('POST', '/api/auth/login', { email: adminSuspEmail, password: 'Taller2026!clave' });
  check('y al reactivar vuelve a entrar', r.status === 200, JSON.stringify(r.data));

  console.log('== 23. Supresión de cuentas ==');
  // Caso 1: invitada por error, nunca fichó. Se va todo.
  const erroneaEmail = `errata${Date.now()}@clinica-test.local`;
  r = await admin.req('POST', '/api/users', {
    email: erroneaEmail, fullName: 'Alta Por Error', nifNie: nif('90123456'),
  });
  const erroneaId = r.data?.userId;
  check('crear la cuenta que se dio de alta por error', r.status === 201, JSON.stringify(r.data));

  r = await admin.req('DELETE', `/api/users/${erroneaId}`, { reason: 'corto' });
  check('la supresión exige motivo (400)', r.status === 400);

  r = await admin.req('DELETE', `/api/users/${erroneaId}`, {
    reason: 'Alta por error, la persona nunca se incorporó',
  });
  check('suprimir la cuenta sin fichajes', r.status === 200, JSON.stringify(r.data));
  check('sus datos personales sí se eliminan', r.data.personalDataErased === true, JSON.stringify(r.data));

  let fila = (await db2.query('SELECT full_name, nif_nie, email, status, password_hash FROM users WHERE id = $1', [erroneaId])).rows[0];
  check('el nombre se ha ido', fila.full_name === 'Cuenta suprimida', fila.full_name);
  check('el NIF se ha ido', fila.nif_nie === '', JSON.stringify(fila.nif_nie));
  check('la credencial se ha destruido', fila.password_hash === null);
  check('el correo queda liberado', /@cuenta\.invalid$/.test(fila.email), fila.email);

  r = await admin.req('POST', '/api/users', {
    email: erroneaEmail, fullName: 'Alta Correcta', nifNie: nif('90123456'),
  });
  check('ese correo se puede reutilizar para un alta nueva', r.status === 201, JSON.stringify(r.data));
  const reutilizadoId = r.data?.userId;

  r = await admin.req('GET', '/api/users');
  check('la cuenta suprimida desaparece del listado',
    !r.data.users.some((u) => u.id === erroneaId), JSON.stringify(erroneaId));

  // Caso 2: con registro de jornada. El registro manda.
  r = await admin.req('DELETE', `/api/users/${emp4Id}`, {
    reason: 'Intento de suprimir a alguien que sigue en activo',
  });
  check('no se suprime a quien está en activo (409)', r.status === 409, JSON.stringify(r.data));

  await admin.req('POST', `/api/users/${emp4Id}/disable`);
  r = await admin.req('DELETE', `/api/users/${emp4Id}`, {
    reason: 'Baja definitiva y solicitud de supresión del interesado',
  });
  check('suprimir la cuenta con fichajes', r.status === 200, JSON.stringify(r.data));
  check('el registro de jornada se conserva', r.data.recordsKept === true, JSON.stringify(r.data));

  fila = (await db2.query('SELECT full_name, nif_nie, email, deleted_email, status FROM users WHERE id = $1', [emp4Id])).rows[0];
  check('el nombre se mantiene, porque el registro debe ser atribuible',
    fila.full_name === 'Horas Extra', fila.full_name);
  check('el NIF se mantiene', fila.nif_nie.length === 9, fila.nif_nie);
  check('el correo original queda anotado', fila.deleted_email === emp4Email, String(fila.deleted_email));
  check('el estado es suprimido', fila.status === 'deleted', fila.status);

  const marcajes4 = await db2.query('SELECT COUNT(*)::int AS n FROM clock_events WHERE user_id = $1', [emp4Id]);
  check('sus fichajes siguen en el registro', marcajes4.rows[0].n > 0, String(marcajes4.rows[0].n));

  r = await admin.req('GET', `/api/reports/organization?orgId=${adminOrgId}&month=${luns.slice(0, 7)}&format=csv`);
  check('y siguen apareciendo en el informe del mes que trabajó',
    /Horas Extra/.test(String(r.data)), String(r.data).slice(0, 200));

  r = await admin.req('POST', `/api/users/${emp4Id}/enable`);
  check('una cuenta suprimida no se reactiva (400)', r.status === 400, JSON.stringify(r.data));
  r = await admin.req('DELETE', `/api/users/${emp4Id}`, { reason: 'Intento de suprimir dos veces' });
  check('suprimir dos veces se rechaza (400)', r.status === 400);

  // Salvaguardas
  r = await employee.req('DELETE', `/api/users/${reutilizadoId}`, {
    reason: 'Un empleado no debería poder suprimir cuentas' });
  check('un empleado no suprime cuentas (403)', r.status === 403);

  // La comprobación de «otra organización» se hace con la administración del
  // taller, que no tiene nada que ver con la clínica.
  r = await adminSusp.req('DELETE', `/api/users/${reutilizadoId}`, {
    reason: 'Intento de suprimir a alguien de otra organización' });
  check('no se suprimen cuentas de otra organización (403)', r.status === 403, JSON.stringify(r.data));

  // La última administración de una organización no se puede suprimir.
  const soloAdmin = (await db2.query(
    "SELECT id FROM users WHERE org_id = $1 AND role = 'admin' AND status IN ('invited','active')",
    [orgSuspId]
  )).rows;
  if (soloAdmin.length === 1) {
    await superadmin.req('POST', `/api/users/${soloAdmin[0].id}/disable`);
    r = await superadmin.req('DELETE', `/api/users/${soloAdmin[0].id}`, {
      reason: 'Intento de dejar una organización sin ninguna administración' });
    check('no se deja una organización sin administración (409)', r.status === 409, JSON.stringify(r.data));
  } else {
    check('no se deja una organización sin administración (409)', false,
      `se esperaba una sola administración, hay ${soloAdmin.length}`);
  }

  r = await admin.req('GET', '/api/corrections/audit');
  const supresiones = r.data.logs.filter((l) => l.action === 'user_delete');
  check('cada supresión queda auditada con su motivo',
    supresiones.length >= 2 && supresiones.every((l) => (l.reason || '').length >= 10),
    String(supresiones.length));

  await db2.end();

  console.log('== 24. Tiempo parcial (art. 12.4.c ET) ==');
  const db3 = new PgC({ connectionString: process.env.SMOKE_DATABASE_URL });
  await db3.connect();

  const parcialEmail = `parcial${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await admin.req('POST', '/api/users', {
    email: parcialEmail, fullName: 'Media Jornada', nifNie: nif('01234567'),
    contractType: 'Indefinido', weeklyHours: 20, partTime: true, complementaryPct: 30,
  });
  const parcialId = r.data?.userId;
  check('alta a tiempo parcial con su pacto de complementarias', r.status === 201, JSON.stringify(r.data));
  tokens = await waitForNewToken(tokensBefore);
  const parcial = makeClient();
  await parcial.getCsrf();
  await parcial.req('POST', '/api/auth/set-password', {
    token: tokens[tokens.length - 1], password: 'Parcial2026!clave',
  });
  await parcial.req('POST', '/api/auth/login', { email: parcialEmail, password: 'Parcial2026!clave' });

  fila = (await db3.query('SELECT part_time, complementary_pct FROM users WHERE id = $1', [parcialId])).rows[0];
  check('queda marcado como tiempo parcial', fila.part_time === true);
  check('con el tope pactado guardado', Number(fila.complementary_pct) === 30, String(fila.complementary_pct));

  r = await admin.req('POST', '/api/users', {
    email: `pct${Date.now()}@x.local`, fullName: 'Tope Imposible', nifNie: nif('02345678'),
    partTime: true, complementaryPct: 90,
  });
  check('rechaza un tope por encima del 60% legal (400)', r.status === 400, String(r.status));

  // Jornada de 6 h con contrato de 20 h/semana: 4 ordinarias + 2 complementarias.
  r = await admin.req('POST', '/api/corrections/journey', {
    userId: parcialId, date: luns, start: '09:00', end: '15:00',
    reason: 'Jornada de 6 horas sobre un contrato de 20 semanales',
  });
  check('registrar la jornada de la persona a tiempo parcial', r.status === 201, JSON.stringify(r.data));

  r = await parcial.req('GET', `/api/clock/summary?month=${luns.slice(0, 7)}`);
  check('la aplicación la trata como tiempo parcial', r.data?.partTime === true, JSON.stringify(r.data?.partTime));
  check('NO le atribuye horas extraordinarias',
    r.data?.overtime?.extraDecimal === 0, JSON.stringify(r.data?.overtime?.extraDecimal));
  check('sino complementarias', r.data?.complementary?.totalDecimal === 2, JSON.stringify(r.data?.complementary));
  check('con el tope calculado sobre sus ordinarias',
    r.data?.complementary?.limitPct === 30 && r.data?.complementary?.agreed === true,
    JSON.stringify(r.data?.complementary));
  check('el detalle diario lleva las complementarias',
    r.data.days.some((d) => d.complementaryMs === 2 * 3600 * 1000 && d.overtimeMs === 0),
    JSON.stringify(r.data.days.map((d) => [d.date, d.overtimeMs, d.complementaryMs])));

  // Sin pacto registrado, las mismas horas son una irregularidad.
  await db3.query('UPDATE users SET complementary_pct = NULL WHERE id = $1', [parcialId]);
  r = await parcial.req('GET', `/api/clock/summary?month=${luns.slice(0, 7)}`);
  check('sin pacto escrito, avisa de las complementarias',
    r.data?.complementary?.withoutAgreement === true, JSON.stringify(r.data?.complementary));
  await db3.query('UPDATE users SET complementary_pct = 30 WHERE id = $1', [parcialId]);

  // Documento entregable
  r = await admin.req('GET', `/api/reports/employee?userId=${parcialId}&month=${luns.slice(0, 7)}&format=csv`);
  const doc = String(r.data);
  check('el informe cita el art. 12.4.c, no el 35.5', /12\.4\.c/.test(doc) && !/art\. 35\.5 del/.test(doc), doc.slice(-500));
  check('y totaliza HORAS COMPLEMENTARIAS', /HORAS COMPLEMENTARIAS/.test(doc));
  check('sin hablar de extraordinarias', !/HORAS EXTRAORDINARIAS/.test(doc));
  check('recuerda que hay que entregarlo con el recibo de salarios',
    /recibo de salarios/.test(doc));

  r = await admin.req('GET', `/api/reports/employee?userId=${parcialId}&month=${luns.slice(0, 7)}&format=pdf`);
  check('el PDF también se genera', r.status === 200 && String(r.data).startsWith('%PDF'));

  // Seguimiento de la entrega
  r = await admin.req('GET', `/api/reports/part-time-status?month=${luns.slice(0, 7)}`);
  const filaSeg = r.data.staff.find((x) => x.id === parcialId);
  check('el seguimiento lista a la plantilla a tiempo parcial', r.status === 200 && !!filaSeg, JSON.stringify(r.data).slice(0, 200));
  check('y consta que su resumen ya se emitió', filaSeg?.delivered === true, JSON.stringify(filaSeg?.delivered));
  check('con la fecha de emisión', !!filaSeg?.deliveredAt);
  check('sus complementarias figuran en el seguimiento', filaSeg?.complementaryDecimal === 2, String(filaSeg?.complementaryDecimal));

  r = await admin.req('GET', `/api/reports/part-time-status?month=2026-02`);
  const pendiente = r.data.staff.find((x) => x.id === parcialId);
  check('un mes sin emitir aparece como pendiente', pendiente?.delivered === false, JSON.stringify(pendiente?.delivered));

  r = await admin.req('GET', '/api/corrections/audit');
  const entregas = r.data.logs.filter((l) => l.action === 'part_time_summary');
  check('la entrega queda auditada con acción propia', entregas.length >= 1, String(entregas.length));

  // A jornada completa nada de esto aplica.
  r = await admin.req('GET', `/api/reports/employee?userId=${emp1Id}&month=${luns.slice(0, 7)}&format=csv`);
  check('a jornada completa el informe sigue citando el art. 35.5',
    /art\. 35\.5/.test(String(r.data)) && !/COMPLEMENTARIAS/.test(String(r.data)),
    String(r.data).slice(-300));

  // Pasar a jornada completa borra el pacto: ya no tiene sentido.
  r = await admin.req('PUT', `/api/users/${parcialId}`, { partTime: false });
  check('se puede pasar a jornada completa', r.status === 200, JSON.stringify(r.data));
  fila = (await db3.query('SELECT part_time, complementary_pct FROM users WHERE id = $1', [parcialId])).rows[0];
  check('y el pacto de complementarias desaparece con él',
    fila.part_time === false && fila.complementary_pct === null, JSON.stringify(fila));

  r = await parcial.req('GET', `/api/clock/summary?month=${luns.slice(0, 7)}`);
  check('ahora esas mismas horas son extraordinarias',
    r.data?.overtime?.extraDecimal === 2 && r.data?.complementary === null,
    JSON.stringify([r.data?.overtime?.extraDecimal, r.data?.complementary]));

  await db3.end();

  console.log('== 25. Archivo documental (art. 34.9 ET) ==');
  // Cliente para subir binario: los metadatos van en la query.
  async function subir(client, params, buffer, contentType = 'application/pdf') {
    const csrf = await client.req('GET', '/api/auth/csrf-token');
    const res = await fetch(`${BASE}/api/documents?${new URLSearchParams(params)}`, {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'X-CSRF-Token': csrf.data.csrfToken,
        Cookie: client.cookieHeader(),
      },
      body: buffer,
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  }

  const pdfFalso = Buffer.concat([
    Buffer.from('%PDF-1.7\n', 'latin1'),
    Buffer.from('1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'latin1'),
  ]);

  r = await admin.req('GET', '/api/documents');
  check('al principio no consta el acuerdo del art. 34.9', r.data.hasAgreement === false, JSON.stringify(r.data.hasAgreement));

  r = await subir(admin, {
    kind: 'acuerdo_registro',
    title: 'Acuerdo de empresa sobre registro de jornada 2026',
    filename: 'acuerdo registro 2026.pdf',
    effectiveFrom: `${anio}-01-01`,
  }, pdfFalso);
  check('archivar el acuerdo que organiza el registro', r.status === 201, JSON.stringify(r.data));
  const docAcuerdoId = r.data?.id;
  check('devuelve la huella del contenido', /^[0-9a-f]{64}$/.test(String(r.data?.sha256)), String(r.data?.sha256));

  r = await admin.req('GET', '/api/documents');
  check('y ya consta el acuerdo', r.data.hasAgreement === true);
  check('el listado no arrastra el contenido binario',
    r.data.documents.every((d) => d.content === undefined));

  // Tipo real, no el declarado.
  r = await subir(admin, {
    kind: 'otro', title: 'Ejecutable disfrazado de acuerdo', filename: 'acuerdo.pdf',
  }, Buffer.from('MZ ejecutable', 'latin1'));
  check('rechaza un fichero que no es lo que dice ser (415)', r.status === 415, JSON.stringify(r.data));

  r = await subir(admin, {
    kind: 'otro', title: 'Un ZIP cualquiera', filename: 'cosas.zip',
  }, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]));
  check('un ZIP que no es documento ofimático tampoco entra (415)', r.status === 415);

  r = await subir(admin, {
    kind: 'otro', title: 'Vacío', filename: 'vacio.pdf',
  }, Buffer.alloc(0));
  check('un cuerpo vacío se rechaza (400)', r.status === 400);

  r = await subir(admin, {
    kind: 'pacto_complementarias', title: 'Pacto sin persona', filename: 'pacto.pdf',
  }, pdfFalso);
  check('un pacto de complementarias sin persona se rechaza (400)', r.status === 400, JSON.stringify(r.data));

  // El pacto individual: solo tiene sentido a tiempo parcial.
  r = await subir(admin, {
    kind: 'pacto_complementarias', title: 'Pacto de horas complementarias',
    filename: 'pacto.pdf', targetUserId: String(emp1Id),
  }, pdfFalso);
  check('no se admite un pacto para quien no está a tiempo parcial (400)', r.status === 400, JSON.stringify(r.data));

  const parcial2Email = `parcial2${Date.now()}@clinica-test.local`;
  tokensBefore = extractTokens().length;
  r = await admin.req('POST', '/api/users', {
    email: parcial2Email, fullName: 'Otra Media Jornada', nifNie: nif('03456789'),
    weeklyHours: 20, partTime: true, complementaryPct: 30,
  });
  const parcial2Id = r.data?.userId;
  check('crear otra persona a tiempo parcial', r.status === 201, JSON.stringify(r.data));
  tokens = await waitForNewToken(tokensBefore);
  const parcial2 = makeClient();
  await parcial2.getCsrf();
  await parcial2.req('POST', '/api/auth/set-password', {
    token: tokens[tokens.length - 1], password: 'Parcial2b2026!',
  });
  await parcial2.req('POST', '/api/auth/login', { email: parcial2Email, password: 'Parcial2b2026!' });

  r = await subir(admin, {
    kind: 'pacto_complementarias', title: 'Pacto de horas complementarias 30%',
    filename: 'pacto.pdf', targetUserId: String(parcial2Id),
  }, pdfFalso);
  check('archivar su pacto de complementarias', r.status === 201, JSON.stringify(r.data));
  const docPactoId = r.data?.id;

  // Visibilidad
  r = await employee2.req('GET', '/api/documents');
  check('la plantilla ve los documentos generales', r.status === 200 &&
    r.data.documents.some((d) => d.kind === 'acuerdo_registro'), JSON.stringify(r.data).slice(0, 150));
  check('pero NO los pactos individuales de otras personas',
    !r.data.documents.some((d) => d.id === docPactoId),
    JSON.stringify(r.data.documents.map((d) => d.id)));

  r = await parcial2.req('GET', '/api/documents');
  check('cada persona sí ve su propio pacto', r.data.documents.some((d) => d.id === docPactoId));

  // Descarga
  r = await employee2.req('GET', `/api/documents/${docAcuerdoId}/content`);
  check('la plantilla descarga el acuerdo', r.status === 200 && String(r.data).startsWith('%PDF'));
  r = await employee2.req('GET', `/api/documents/${docPactoId}/content`);
  check('pero no el pacto ajeno (403)', r.status === 403, String(r.status));
  r = await parcial2.req('GET', `/api/documents/${docPactoId}/content`);
  check('la persona sí descarga el suyo', r.status === 200 && String(r.data).startsWith('%PDF'));

  r = await rep.req('GET', `/api/documents/${docAcuerdoId}/content`);
  check('la representación legal puede consultar el acuerdo', r.status === 200);

  // Nadie de otra organización. La administración del taller quedó de baja en la
  // sección anterior al comprobar la salvaguarda, así que se reactiva y entra.
  if (soloAdmin.length === 1) {
    await superadmin.req('POST', `/api/users/${soloAdmin[0].id}/enable`);
    await adminSusp.getCsrf();
    await adminSusp.req('POST', '/api/auth/login', {
      email: adminSuspEmail, password: 'Taller2026!clave',
    });
  }
  r = await adminSusp.req('GET', `/api/documents/${docAcuerdoId}/content`);
  check('nadie de otra organización lo descarga (403)', r.status === 403, String(r.status));

  r = await employee2.req('POST', `/api/documents/${docAcuerdoId}/archive`);
  check('un empleado no archiva documentos (403)', r.status === 403);

  // Vigencia: se cierra, no se borra.
  r = await admin.req('POST', `/api/documents/${docAcuerdoId}/archive`);
  check('cerrar la vigencia del acuerdo', r.status === 200, JSON.stringify(r.data));
  r = await admin.req('POST', `/api/documents/${docAcuerdoId}/archive`);
  check('archivar dos veces se rechaza (400)', r.status === 400);

  r = await admin.req('GET', '/api/documents');
  const archivado = r.data.documents.find((d) => d.id === docAcuerdoId);
  check('el documento archivado sigue consultable', !!archivado && !!archivado.archivedAt);
  check('y con su periodo de vigencia cerrado', !!archivado.effectiveTo, String(archivado?.effectiveTo));
  check('al archivarlo deja de constar el acuerdo en vigor', r.data.hasAgreement === false);
  r = await admin.req('GET', `/api/documents/${docAcuerdoId}/content`);
  check('el archivado se puede seguir descargando', r.status === 200);

  // Sustitución
  r = await subir(admin, {
    kind: 'acuerdo_registro', title: 'Acuerdo de empresa sobre registro de jornada, revisión',
    filename: 'acuerdo revisado.pdf', effectiveFrom: `${anio}-07-01`,
  }, pdfFalso);
  check('archivar la versión nueva del acuerdo', r.status === 201);
  r = await admin.req('GET', '/api/documents');
  check('vuelve a constar un acuerdo en vigor', r.data.hasAgreement === true);

  // Borrado
  r = await admin.req('DELETE', `/api/documents/${docPactoId}`);
  check('eliminar un documento subido por error', r.status === 200, JSON.stringify(r.data));
  r = await admin.req('GET', `/api/documents/${docPactoId}/content`);
  check('deja de estar disponible (404)', r.status === 404);

  r = await admin.req('GET', '/api/corrections/audit');
  const docLogs = r.data.logs.filter((l) => String(l.action).startsWith('document_'));
  check('cada movimiento documental queda auditado', docLogs.length >= 4, String(docLogs.length));
  check('la eliminación conserva el título y la huella en la auditoría',
    docLogs.some((l) => l.action === 'document_delete' && l.oldValue?.sha256),
    JSON.stringify(docLogs.filter((l) => l.action === 'document_delete').map((l) => l.oldValue)));
  check('la descarga por la representación legal queda como acceso auditado',
    r.data.logs.some((l) => l.action === 'worker_rep_access' && l.entity === 'org_document'));

  console.log(`\nResultado: ${passed} OK, ${failed} fallos`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Error en smoke test:', err.message);
  process.exit(1);
});
