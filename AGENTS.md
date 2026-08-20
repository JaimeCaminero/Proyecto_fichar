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
- `server/src/routes/` — auth, clock, orgs, users, corrections, reports, calendar, documents.
- `server/src/services/` — máquina de estados de fichaje, cálculo de horas, calendario laboral,
  clasificación de horas extraordinarias y complementarias, email, PDF/CSV, auditoría,
  identificadores fiscales, tipos de fichero, cierre automático de jornadas.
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
13. **A tiempo parcial NO existen las horas extraordinarias.** El exceso sobre la jornada son **complementarias** (art. 12.4.c ET): otra figura jurídica, otro régimen, otra retribución y otro tope. `classifyOvertime` recibe `partTime` y las manda a un cubo distinto; el tope anual de 80 h del art. 35.2 **no** les aplica. Nunca sumes los dos conceptos en una sola cifra: quien la lea la llevará a una nómina.
14. **El trabajo en día festivo, de descanso o de ausencia no es una hora extraordinaria.** Va a `nonWorkingMs`, aparte, porque se retribuye distinto. Un día sin jornada ordinaria que cumplir no puede generar «exceso» sobre nada.
15. **El rango de un mes se calcula con aritmética de fechas en SQL, nunca concatenando `-31`.** `2026-02-31` no es una fecha y PostgreSQL rechaza la consulta entera; el fallo aparece solo en meses de menos de 31 días. Usa `loadAbsencesForMonth` o `($1::date) + INTERVAL '1 month'`.
16. **Ninguna cuenta se borra físicamente.** `audit_logs` referencia `users` con `ON DELETE RESTRICT` y toda cuenta nace con un asiento de auditoría, así que el `DELETE` es imposible por diseño y está bien que lo sea. «Suprimir» es: credencial destruida, sesiones revocadas, correo liberado y estado `deleted`. El nombre y el NIF se conservan mientras exista registro dentro del plazo legal, porque el art. 34.9 exige que ese registro sea atribuible a una persona identificada.
17. **Los límites de intentos cuentan solo los fallos y van por IP + cuenta.** Un límite por IP a secas bloquea a una plantilla entera que ficha desde el mismo router; un límite solo por cuenta permite dejar a un compañero sin acceso a propósito. Están los dos, y `skipSuccessfulRequests` es lo que hace que el uso legítimo no gaste cupo.
18. **Los ficheros subidos se validan por su firma binaria**, no por el `Content-Type` que declara el cliente (`services/fileType.js`), y se sirven siempre como adjunto con `nosniff`.

## Los cuatro roles
| Rol | Alcance | Pantallas propias |
|---|---|---|
| `superadmin` | La plataforma. Sin organización propia (`org_id IS NULL`), por eso no ficha. | `/admin/orgs` (alta, edición y suspensión de organizaciones) |
| `admin` | SU organización, completa. | `/admin` panel de control, `/admin/journeys` registro manual, `/admin/calendar` calendario y ausencias, `/admin/documents` documentación, `/admin/organization` ajustes, más empleados/subsanaciones/informes/auditoría |
| `worker_rep` | Representación legal (art. 34.9 ET): **solo lectura** del registro de la plantilla. No ficha por nadie, no subsana, no da de alta ni de baja. | `/admin` registro de la plantilla e `/admin/reports` |
| `employee` | Solo lo suyo. | `/` su jornada, `/registro` su historial, `/perfil` sus datos y la documentación que le afecta |

`requireStaffRead` es el middleware para lo que la representación legal puede
consultar: deja pasar a `admin` y `superadmin` siempre, y a `worker_rep` solo si su
organización no le ha retirado el acceso (`organizations.worker_rep_access`). Las
rutas que lo usan **tienen que auditar** la consulta cuando `req.isWorkerRep`.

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
npm test            # tests unitarios: timeCalc, clockState, spanishId, workCalendar,
                    #   overtime y fileType (102 casos)
npm run purge       # simula la purga de retención (no borra)
npm run purge:apply # aplica la purga
npm run smoke       # test E2E del API (278 checks; requiere servidor arrancado, EMAIL_DEV_LOG=true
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
