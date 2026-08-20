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
- **Seguridad**: HTTPS (TLS 1.3), cookies httpOnly + SameSite=Strict, CSRF por sesión, cabeceras con CSP, validación zod en todas las rutas, RBAC. El límite de intentos de acceso va **por IP y cuenta**, contando solo los fallos: así una plantilla entera puede fichar detrás del router de la oficina sin bloquearse entre ella, y sigue habiendo un techo por IP que corta el barrido de muchas cuentas desde un mismo origen.
- **Calendario laboral y ausencias**: festivos nacionales (importables, incluido el Viernes Santo, que se calcula), autonómicos y locales; vacaciones, bajas y permisos. Sin esto, la jornada prevista de cada mes sería una resta contra «lunes a viernes» y cualquier cifra de exceso resultaría falsa.
- **Horas extraordinarias (art. 35.5 ET)**: totalización mensual de ordinarias y extraordinarias, con el trabajo en día festivo, de descanso o de ausencia en un cubo aparte —su retribución es distinta—, aviso del límite de 9 h diarias del art. 34.3 y del tope anual del art. 35.2. Sale impreso en los informes.
- **Tiempo parcial (art. 12.4.c ET)**: a tiempo parcial no existen las horas extraordinarias; el exceso son **complementarias**, con su pacto escrito y su tope (30%, ampliable al 60% por convenio). Se computan aparte, se avisa si no hay pacto registrado y la pantalla de Informes lleva el seguimiento mes a mes de a quién se le ha entregado su resumen.
- **Archivo documental (art. 34.9 ET)**: el acuerdo o la decisión que organiza el registro, el convenio, las actas de consulta y los pactos individuales, guardados en la base de datos con su huella SHA-256 y verificación del tipo real de fichero. Si falta el acuerdo, el panel lo avisa.
- **Panel de administración**: gestión de organizaciones (alta, edición, y suspensión reversible que corta el acceso sin tocar los registros) y de empleados (alta con invitación por email, edición, cambio de rol, baja, reactivación y supresión de la cuenta conservando el registro legal).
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
| **Administrador de organización** | Su empresa entera: panel de control con el estado de la plantilla en vivo, alta y baja de empleados, registro manual de jornadas, subsanaciones, calendario y ausencias, informes, documentación, auditoría y los ajustes de la organización. Ficha como cualquier otra persona. |
| **Representación legal de los trabajadores** | Solo lectura del registro de la plantilla (art. 34.9 ET). No ficha por nadie, no subsana y no da de alta ni de baja. **Cada consulta suya queda auditada**, y su organización puede retirarle el acceso si el convenio lo limita. |
| **Empleado** | Solo lo suyo: fichar, consultar su registro, descargar su propio informe y consultar la documentación que rige cómo se registra su jornada. |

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
| Registro diario, inalterable (art. 34.9 ET) | Tabla `clock_events` append-only con triggers anti UPDATE/DELETE |
| Registro «organizado y documentado» (art. 34.9) | Archivo documental con el acuerdo de empresa, convenio y actas de consulta |
| Conservación 4 años | Garantía en la propia base de datos: el trigger solo admite DELETE si la sesión declara que está purgando **y** la fila tiene más de 4 años |
| Disponibilidad inmediata para Inspección | Export PDF/CSV por persona y de toda la plantilla |
| Trabajador accede a su registro | Panel privado del empleado, con descarga propia |
| Representación legal accede al registro | Rol `worker_rep` de solo lectura, con cada consulta auditada |
| Horas extraordinarias (art. 35.5) | Totalización mensual impresa en el informe, con las de día no laborable aparte |
| Tiempo parcial (art. 12.4.c) | Horas complementarias separadas, con su tope, y seguimiento de la entrega mensual |
| Pacto de complementarias por escrito (art. 12.5) | Se archiva el pacto y se avisa cuando hay horas sin pacto registrado |
| RGPD | Minimización de datos, sin biometría, cifrado en tránsito, hashing de contraseñas y supresión de cuenta que respeta el plazo legal del registro |

Lo que **no** cubre y conviene saber: no decide si las horas extraordinarias se
abonan o se compensan con descanso (art. 35.1), porque eso no se puede inferir de
unos marcajes; y no hay acceso remoto directo para la Inspección, porque el
reglamento que lo exigiría no está aprobado. Ver `TODO.md`.

## Verificación

```bash
cd server
npm test                      # 102 pruebas unitarias del cálculo de horas, calendario,
                              # NIF/CIF, tipos de fichero y máquina de estados
npm run smoke                 # 278 comprobaciones end-to-end contra la API real
```

El smoke test necesita base recreada y servidor recién arrancado: comprueba
límites de intentos de acceso y datos que quedan de la pasada anterior.
