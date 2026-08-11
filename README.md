# Fichaje Digital — Sistema de Control Horario

Sistema de registro de jornada laboral conforme a la normativa española (Real Decreto-ley 8/2019, art. 34.9 del Estatuto de los Trabajadores) y RGPD/AEPD. Registro digital, inalterable, trazable y exportable para Inspección de Trabajo.

## Características principales

- **Cuentas individuales** por empleado (email + contraseña, bcrypt ≥ 10). Sin biometría (prohibida por la AEPD en el ámbito laboral).
- **Cierre de sesión automático** tras 2 minutos de inactividad de ratón/teclado.
- **Panel privado**: cada empleado solo ve sus propios fichajes, saldo de horas y botones de acción.
- **Servidor como única fuente de tiempo**: todos los marcajes usan timestamp UTC del backend; se ignora el reloj del cliente.
- **Máquina de estados validada en backend**: Entrada → (Pausa → Fin pausa)* → Salida.
- **Registros inmutables (append-only)**: la tabla `clock_events` no admite UPDATE ni DELETE (bloqueado por triggers a nivel de base de datos).
- **Subsanación de errores**: los administradores corrigen creando registros subsanados (nunca borrando); cada corrección queda en `audit_logs` con admin, timestamp, valores y motivo obligatorio.
- **Exportación para Inspección**: PDF y CSV con datos de empresa, trabajador y detalle diario/mensual.
- **Retención de 4 años** de los registros.
- **Seguridad**: HTTPS (TLS 1.3), cookies httpOnly + SameSite, CSRF, rate limiting, cabeceras de seguridad, validación de entradas, RBAC.
- **Panel de administración**: alta de organizaciones (nombre, CIF, CCC) y empleados con invitación por email para definir contraseña.

## Arquitectura

```
├── server/    API Node.js (Express) + PostgreSQL
├── client/    Frontend React (Vite)
├── deploy/    Docker Compose + Caddy (TLS 1.3) para VPS
```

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
   npm run seed       # crea organización demo + admin
   npm run dev
   ```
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
