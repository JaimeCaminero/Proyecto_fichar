# AGENTS.md — Contexto del proyecto

## Qué es esto
Sistema de control horario (fichaje digital) conforme a la normativa española y RGPD. Multiusuario con cuentas individuales, registros inmutables y exportación para Inspección de Trabajo.

## Stack
- **Backend**: Node.js + Express + PostgreSQL (`pg`, SQL en migraciones, sin ORM por auditabilidad).
- **Frontend**: React + Vite, React Router, fetch contra `/api`.
- **Despliegue**: Docker Compose + Caddy (TLS 1.3) en VPS.

## Estructura
- `server/src/config.js` — configuración y validación de variables de entorno.
- `server/src/db/` — pool y migraciones (`migrations/NNN_*.sql`, runner `migrate.js`).
- `server/src/middleware/` — auth (sesión), RBAC, rate limit, CSRF, validación (zod).
- `server/src/routes/` — auth, clock, orgs, users, corrections, reports.
- `server/src/services/` — máquina de estados de fichaje, cálculo de horas, email, PDF/CSV, auditoría.
- `client/src/pages/` — Login, SetPassword, Dashboard (empleado), admin/*.
- `client/src/hooks/useIdleLogout.js` — logout automático a los 2 min de inactividad.

## Reglas de negocio CRÍTICAS (no romper)
1. `clock_events` es **append-only**: PROHIBIDO UPDATE/DELETE (hay triggers en BD; no los quites). Las correcciones son nuevos eventos con `source='correction'` + entrada en `audit_logs` con motivo obligatorio.
2. Timestamps de fichaje: **solo `NOW()` del servidor PostgreSQL (UTC)**. Jamás aceptar hora del cliente.
3. Máquina de estados: `out → in (work) ⇄ pause → out`. Validar siempre en backend (`services/clockState.js`).
4. Un empleado NUNCA ve datos de otro: filtrar siempre por `req.session.userId` salvo en rutas admin.
5. Contraseñas con bcrypt coste ≥ 10. Tokens de invitación: aleatorios, un solo uso, caducidad 72h, guardados hasheados (SHA-256).
6. Sin biometría en ningún flujo.

## Comandos
```bash
# Backend
cd server && npm install
npm run migrate     # aplicar migraciones
npm run seed        # datos iniciales (org demo + admin)
npm run dev         # API en :3000
npm run smoke       # test E2E del API (46 checks; requiere servidor en :3000, EMAIL_DEV_LOG=true
                    #   y SMOKE_ADMIN_PASSWORD/SMOKE_DATABASE_URL en el entorno)

# Frontend
cd client && npm install
npm run dev         # :5173 con proxy a :3000
npm run build       # build producción → client/dist (lo sirve Express)
```

## Estilo
- JS ESM en backend y frontend. Código en inglés, textos de UI en español.
- Validar TODA entrada con zod en el borde (routes).
- Consultas siempre parametrizadas (`$1, $2...`). Nunca concatenar SQL.
