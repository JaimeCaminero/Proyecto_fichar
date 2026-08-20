# Fichaje Digital — Sistema de Control Horario

Sistema de registro de jornada laboral conforme a la normativa española (Real Decreto-ley 8/2019, art. 34.9 del Estatuto de los Trabajadores) y RGPD/AEPD. Registro digital, inalterable, trazable y exportable para Inspección de Trabajo.

## Características principales

- **Cuentas individuales** por empleado (email + contraseña, bcrypt coste 12). Sin biometría (prohibida por la AEPD en el ámbito laboral).
- **Cierre de sesión automático** tras 10 minutos de inactividad de ratón, teclado o pantalla táctil (el plazo se define en `client/src/hooks/useIdleLogout.js`; los textos de la interfaz lo leen de ahí).
- **Panel privado**: cada empleado solo ve sus propios fichajes, su saldo de horas y sus botones de acción, y puede **descargar su propio registro** en PDF/CSV (derecho de acceso del art. 34.9 ET).
- **Servidor como única fuente de tiempo**: todos los marcajes usan timestamp UTC del backend; se ignora el reloj del cliente.
- **Máquina de estados validada en backend**: Entrada → (Pausa → Fin pausa)* → Salida.
- **Turnos nocturnos**: una jornada que cruza medianoche se computa e imprime como una sola jornada imputada al día de entrada, con la salida marcada `(+1)`.
- **Registros inmutables (append-only)**: la tabla `clock_events` no admite UPDATE ni DELETE (bloqueado por triggers a nivel de base de datos).
- **Subsanación de errores**: los administradores corrigen creando registros subsanados (nunca borrando); cada corrección queda en `audit_logs` con admin, timestamp, valores y motivo obligatorio.
- **Exportación para Inspección**: PDF y CSV con datos de empresa, trabajador y detalle diario/mensual, con las incidencias señaladas al pie.
- **Retención de 4 años** de los registros, con **copias de seguridad diarias automáticas** (servicio `backup` del compose, verificadas y con rotación).
- **Seguridad**: HTTPS (TLS 1.3), cookies httpOnly + SameSite=Strict, CSRF por sesión, rate limiting, cabeceras con CSP, validación zod en todas las rutas, RBAC.
- **Panel de administración**: gestión de organizaciones (alta y edición de nombre, razón social, CIF y CCC) y de empleados (alta con invitación por email, edición, cambio de rol, baja y reactivación).
- **Recuperación de contraseña**: autoservicio («he olvidado mi contraseña») y restablecimiento iniciado por el administrador, con enlaces de un solo uso válidos 2 horas. El administrador nunca conoce la contraseña de nadie.
- **Información RGPD en la aplicación** (art. 13) y contrato de encargado de tratamiento en `docs/`.

## Arquitectura

```
├── server/    API Node.js (Express) + PostgreSQL
├── client/    Frontend React (Vite)
├── deploy/    Docker Compose + Caddy (TLS 1.3) para VPS
```

## Roles

| Rol | Qué gestiona |
|---|---|
| **Superadministrador** | La plataforma: da de alta organizaciones e invita a su administrador. No tiene organización propia, así que no ficha. |
| **Administrador de organización** | Su empresa entera: panel de control con el estado de la plantilla en vivo, alta y baja de empleados, registro manual de jornadas, subsanaciones, informes, auditoría y los datos y ajustes de la organización. |
| **Empleado** | Solo lo suyo: fichar, consultar su registro y descargar su propio informe. |

## Registro manual de jornada

Además del fichaje en tiempo real hay un alta manual para los olvidos: se indica el
día, la hora de entrada, la de salida y, opcionalmente, la pausa para comer. La
aplicación genera los marcajes correspondientes y calcula el tiempo efectivo.

Nunca se hace pasar por un fichaje en tiempo real: los marcajes quedan como
**declarados**, con motivo obligatorio y con constancia de quién los dio de alta.
Cada organización decide en sus ajustes si su plantilla puede registrar sus propias
jornadas o si solo lo hace la administración.

## Requisitos

- Node.js ≥ 20, PostgreSQL ≥ 15 (o Docker).

## Puesta en marcha (desarrollo)

1. Copia `.env.example` a `.env` y configura (BD, SMTP, secretos).
2. Levanta PostgreSQL (ver `deploy/docker-compose.yml` o uno local).
3. Backend:
   ```bash
   cd server
   npm install
   npm run migrate    # crea esquema
   npm run seed       # organización demo + las cuentas de las variables DEMO_*
   npm run dev
   ```
   El seed imprime las cuentas creadas con su contraseña. Se configuran en `.env`
   (`SEED_ADMIN_*` para el superadministrador, `DEMO_ADMIN_*` y `DEMO_USER_*` para
   el administrador y el empleado de la organización demo). Si dejas una contraseña
   vacía, esa cuenta no se crea: el mismo seed sirve para un despliegue real sin
   sembrar cuentas de ejemplo. Nunca sobrescribe la contraseña de una cuenta que ya
   existe.
4. Frontend:
   ```bash
   cd client
   npm install
   npm run dev        # http://localhost:5173 (proxy a la API)
   ```

## Despliegue en VPS (producción)

Ver `deploy/README.md`. Docker Compose con Caddy como reverse proxy: HTTPS automático (Let's Encrypt) con TLS 1.3.

## Cumplimiento legal (resumen)

| Requisito | Implementación |
|---|---|
| Registro diario, inalterable | Tabla `clock_events` append-only con triggers anti UPDATE/DELETE |
| Conservación 4 años | Política de retención + backups (ver deploy) |
| Disponibilidad inmediata para Inspección | Export PDF/CSV desde el panel admin |
| Trabajador accede a su registro | Dashboard privado del empleado |
| RGPD | Minimización de datos, sin biometría, cifrado en tránsito y hashing de contraseñas |
