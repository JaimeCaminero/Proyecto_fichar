/**
 * Smoke test end-to-end del API (requiere servidor en :3000 y EMAIL_DEV_LOG=true).
 * Uso: $env:SMOKE_ADMIN_PASSWORD="..."; node scripts/smoke.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const BASE = 'http://localhost:3000';
const LOG = join(dirname(fileURLToPath(import.meta.url)), '..', 'server-test.log');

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

function extractTokens() {
  try {
    const content = readFileSync(LOG, 'utf8');
    return [...content.matchAll(/set-password\?token=([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
  } catch {
    return [];
  }
}

async function waitForNewToken(previousCount, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const tokens = extractTokens();
    if (tokens.length > previousCount) return tokens;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timeout esperando email de invitación en el log');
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
  const cif = `B${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const adminEmail = `admin${Date.now()}@clinica-test.local`;
  let tokensBefore = extractTokens().length;
  r = await superadmin.req('POST', '/api/orgs', {
    name: 'Clínica Test', legalName: 'Clínica Test S.L.', cif, ccc: '280123456789',
    adminEmail, adminName: 'Admin Clínica', adminNif: '12345678Z',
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
    email: empEmail, fullName: 'Empleado Uno', nifNie: '23456789A',
    contractType: 'Tiempo completo', weeklyHours: 40,
  });
  check('crear empleado 1', r.status === 201, JSON.stringify(r.data));
  const emp1Id = r.data?.userId;

  const emp2Email = `emp2${Date.now()}@clinica-test.local`;
  r = await admin.req('POST', '/api/users', {
    email: emp2Email, fullName: 'Empleado Dos', nifNie: '34567890B',
  });
  check('crear empleado 2', r.status === 201, JSON.stringify(r.data));
  const emp2Id = r.data?.userId;

  r = await admin.req('POST', '/api/users', { email: `bad${Date.now()}@x.local`, fullName: 'Malo', nifNie: 'XYZ' });
  check('NIF inválido rechazado (400)', r.status === 400);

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
  await pg.end();

  console.log(`\nResultado: ${passed} OK, ${failed} fallos`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Error en smoke test:', err.message);
  process.exit(1);
});
