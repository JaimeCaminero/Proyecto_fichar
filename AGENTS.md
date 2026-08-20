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
- `client/src/pages/` — Login, SetPassword (invitación y restablecimiento), ForgotPassword, Privacy, Dashboard (empleado), admin/*.
- `client/src/hooks/useIdleLogout.js` — logout automático por inactividad. Exporta `IDLE_MINUTES` (10): **cambia solo esa constante**, los textos de la interfaz y del pie la leen de ahí.
- `client/src/hooks/useOrgScope.js` — organización activa del superadmin; las pantallas admin **no deben pedir datos hasta que `ready` sea true**.
- `client/src/styles.css` — sistema de diseño completo en tokens. Tema claro único; no hay clases sueltas de color, todo sale de las variables de `:root`.
- `client/src/brand.js` — nombre y textos de marca. **Único sitio donde cambiar el nombre del producto.**
- `client/src/components/` — Brand, Icons (SVG en línea), Ui (Alert/Field/Modal/Empty/PageHead), PunchCard, DayTimeline, AuthShell, Layout.

## Convenciones de frontend
- Colores, radios, sombras y tamaños de texto **siempre por token** (`var(--…)`), nunca hex a pelo.
- El color nunca es el único portador de significado: los estados llevan texto o icono (`Alert`, `pill`, leyenda de `DayTimeline`).
- `font-variant-numeric: tabular-nums` (clase `.tnum`) solo en columnas de números y en contadores que cambian en sitio. Los números grandes estáticos usan cifras proporcionales.
- Una sola cifra protagonista (`.hero-value`) por pantalla.

## Reglas de negocio CRÍTICAS (no romper)
1. `clock_events` es **append-only**: PROHIBIDO UPDATE/DELETE (hay triggers en BD; no los quites). Las correcciones son nuevos eventos con `source='correction'` + entrada en `audit_logs` con motivo obligatorio.
2. Timestamps de fichaje: **solo `NOW()` del servidor PostgreSQL (UTC)**. Jamás aceptar hora del cliente.
3. Máquina de estados: `out → in (work) ⇄ pause → out`. Validar siempre en backend (`services/clockState.js`).
4. Un empleado NUNCA ve datos de otro: filtrar siempre por `req.session.userId` salvo en rutas admin.
5. Contraseñas con bcrypt coste ≥ 10. Tokens de invitación: aleatorios, un solo uso, caducidad 72h, hasheados (SHA-256). Los de restablecimiento igual, pero con caducidad 2h.
6. Sin biometría en ningún flujo.
7. **El alta manual de jornada NO relaja la inalterabilidad.** `services/journey.js` inserta los 2–4 marcajes con `source='correction'` y una sola entrada de auditoría con motivo obligatorio; `recorded_at` lo sigue fijando el servidor. Nunca insertes marcajes manuales como `source='web'`: eso haría pasar por fichado en tiempo real algo que se declaró después.
8. **Horas de pared → UTC solo con `wallTimeToUtc`.** El formulario manual da «08:00 del día 14» en hora local española; interpretarlo como UTC desplaza cada marcaje 1 o 2 horas según la época del año. Hay tests de los dos cambios de hora.
9. **El cálculo de horas se hace sobre la secuencia COMPLETA de eventos, nunca agrupando por día primero.** Cada jornada se imputa al día civil (Europe/Madrid) de su ENTRADA, así un turno de 22:00 a 06:00 cuenta sus 8 h en el día de entrada. Agrupar antes de calcular partía el tramo y daba 0 horas. Usa `computeDays` / `dailyBreakdown` de `services/timeCalc.js`; toda consulta mensual necesita **un día de margen a cada lado** para capturar el marcaje de salida del último turno.
10. Nunca se destruye ni se inventa tiempo. Los tramos abiertos se marcan `incomplete` y los anómalos (> 20 h) `review`, para que el administrador los subsane.
11. **La retención de 4 años la garantiza la BASE DE DATOS, no el código.** El trigger de `clock_events` y `audit_logs` solo admite un `DELETE` si la sesión ha hecho `SET LOCAL fichaje.purge='on'` **y** la fila tiene más de 4 años (`fichaje_min_retention()`). Los `UPDATE` están prohibidos siempre, incluso durante una purga. No toques esa función para "arreglar" un borrado: si algo no se puede borrar, es que no debe borrarse. Cada purga se anota en `retention_purges`.
12. **NIF, NIE y CIF se validan por dígito de control**, no por formato (`services/spanishId.js`). Estos datos van impresos en el informe para la Inspección. Usa `nifNieSchema` y `cifSchema` de `middleware/validate.js`; nunca una expresión regular a mano.

## Los tres roles
| Rol | Alcance | Pantallas propias |
|---|---|---|
| `superadmin` | La plataforma. Sin organización propia (`org_id IS NULL`), por eso no ficha. | `/admin/orgs` (alta y edición de organizaciones) |
| `admin` | SU organización, completa. | `/admin` panel de control, `/admin/journeys` registro manual, `/admin/organization` datos y ajustes, más empleados/subsanaciones/informes/auditoría |
| `employee` | Solo lo suyo. | `/` su jornada y su propio informe |

Al añadir una pantalla de administración: si es de una organización concreta usa
`useOrgScope()` + `<OrgPicker>`; si es exclusiva de un rol, envuélvela en
`<Protected roles={[...]}>` **dentro** de `/admin` y comprueba también el rol en la
ruta del API. Nunca dependas solo de ocultar el enlace en la barra lateral.

## Comandos
```bash
# Backend
cd server && npm install
npm run migrate     # aplicar migraciones
npm run seed        # datos iniciales (org demo + admin)
npm run dev         # API en :3000
npm test            # tests unitarios: timeCalc, clockState y spanishId (51 casos)
npm run purge       # simula la purga de retención (no borra)
npm run purge:apply # aplica la purga
npm run smoke       # test E2E del API (116 checks; requiere servidor arrancado, EMAIL_DEV_LOG=true
                    #   y SMOKE_ADMIN_PASSWORD/SMOKE_DATABASE_URL en el entorno).
                    #   Admite SMOKE_BASE_URL y SMOKE_LOG_FILE para pasarlo contra
                    #   una instancia desechable sin tocar la de desarrollo.

# Frontend
cd client && npm install
npm run dev         # :5173 con proxy a :3000
npm run build       # build producción → client/dist (lo sirve Express)
```

## Estilo
- JS ESM en backend y frontend. Código en inglés, textos de UI en español.
- Validar TODA entrada con zod en el borde (routes).
- Consultas siempre parametrizadas (`$1, $2...`). Nunca concatenar SQL.
