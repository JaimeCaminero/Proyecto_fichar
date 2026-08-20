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

  await db.end();

  console.log(`\nResultado: ${passed} OK, ${failed} fallos`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Error en smoke test:', err.message);
  process.exit(1);
});
