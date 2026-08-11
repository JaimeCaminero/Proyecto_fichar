/**
 * Cliente HTTP: fetch con cookies (sesión) + token CSRF automático.
 */
let csrfToken = null;

async function ensureCsrf() {
  if (csrfToken) return csrfToken;
  const res = await fetch('/api/auth/csrf-token', { credentials: 'same-origin' });
  const data = await res.json();
  csrfToken = data.csrfToken;
  return csrfToken;
}

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function api(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = await ensureCsrf();

  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 403 && !path.includes('csrf')) {
    // Posible token CSRF caducado: renovar y reintentar una vez
    if (method !== 'GET') {
      csrfToken = null;
      headers['X-CSRF-Token'] = await ensureCsrf();
      const retry = await fetch(path, {
        method,
        headers,
        credentials: 'same-origin',
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return handleResponse(retry);
    }
  }
  return handleResponse(res);
}

async function handleResponse(res) {
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }

  if (!res.ok) {
    const message = (data && data.error) || `Error ${res.status}`;
    throw new ApiError(message, res.status, data?.details);
  }
  return data;
}

export function resetCsrf() {
  csrfToken = null;
}
