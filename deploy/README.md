# Despliegue en VPS (producción)

## Requisitos
- VPS con Docker y Docker Compose.
- Dominio apuntando a la IP del VPS (registro A).
- Puertos 80 y 443 abiertos (Let's Encrypt los necesita).

## Pasos

1. Copia el proyecto al VPS y entra en `deploy/`:
   ```bash
   cd deploy
   cp .env.example .env
   nano .env   # DOMAIN, DB_PASSWORD, SESSION_SECRET, SMTP...
   ```

2. Construye y arranca:
   ```bash
   docker compose build
   docker compose up -d
   ```
   Caddy obtiene el certificado HTTPS automáticamente (TLS 1.3).

3. Inicializa la base de datos y crea el superadmin:
   ```bash
   docker compose exec app node src/db/migrate.js
   docker compose exec -e SEED_ADMIN_EMAIL=admin@tuempresa.com app node src/db/seed.js
   ```
   La contraseña generada se muestra una sola vez en la salida.

4. Entra en `https://tu-dominio`, crea la organización y su administrador,
   y empieza a dar de alta empleados (recibirán la invitación por email).

## Copias de seguridad (retención 4 años — obligatorio por ley)

**Ya están automatizadas.** El servicio `backup` del compose hace un volcado
comprimido cada noche (03:30 UTC por defecto), comprueba que no esté corrupto y
borra los de más de 1500 días (≈ 4 años + un mes de margen). No hay que montar
ningún cron en el VPS.

Se configuran en `deploy/.env`:

```bash
BACKUP_AT=03:30              # hora del volcado (UTC)
BACKUP_RETENTION_DAYS=1500   # ~4 años y un mes
```

Comprobaciones:

```bash
docker compose logs backup      # ver los volcados y su resultado
ls -lh backups/                 # los ficheros fichaje_AAAAMMDD_HHMMSS.sql.gz
docker compose run --rm backup sh /usr/local/bin/backup.sh   # forzar uno ahora
```

### Copia fuera del servidor (imprescindible)

Los volcados locales protegen de un borrado accidental o de la corrupción de una
tabla, **no de perder la máquina**. Un disco que muere o una cuenta suspendida se
llevan los 4 años de registro que la ley obliga a poder presentar.

El servicio `backup-offsite` lo resuelve con rclone, que vale igual para S3,
Backblaze B2, Google Drive o SFTP:

1. En tu equipo, configura el destino y quédate con el `rclone.conf` resultante:
   ```bash
   rclone config          # crea un remoto, p. ej. llamado "s3remoto"
   base64 -w0 ~/.config/rclone/rclone.conf   # en macOS: base64 -i ...
   ```
2. Pega el resultado en `deploy/.env`:
   ```bash
   OFFSITE_REMOTE=s3remoto:mi-bucket/fichaje
   RCLONE_CONFIG_BASE64=<la cadena base64>
   OFFSITE_AT=04:30
   ```
3. `docker compose up -d backup-offsite` y comprueba:
   ```bash
   docker compose logs backup-offsite
   docker compose run --rm backup-offsite sh /usr/local/bin/offsite.sh   # forzar ahora
   ```

Si dejas `OFFSITE_REMOTE` vacío el servicio arranca, avisa en el log de que la
réplica está desactivada y no hace nada más.

> Se usa `rclone copy`, no `sync`: `sync` borraría en el destino lo que desaparece
> del origen, así que un borrado local (accidental o malicioso) se propagaría. Con
> `copy` el destino solo crece; la retención remota se gestiona con el versionado y
> las reglas de ciclo de vida del bucket.

**Prueba la restauración al menos una vez.** Una copia que nunca se ha restaurado
no es una copia:

```bash
gunzip -c backups/fichaje_XXXX.sql.gz | docker compose exec -T db psql -U fichaje fichaje
```

## Purga tras el plazo de conservación

La normativa laboral obliga a conservar el registro **4 años**; el RGPD pide no
conservarlo más de lo necesario. `RETENTION_MONTHS` (51 por defecto: 4 años y un
trimestre de margen) fija el plazo real.

```bash
docker compose exec app npm run purge          # simulación: dice qué borraría
docker compose exec app npm run purge:apply    # borra y lo anota
```

La garantía no está en el código: **la base de datos rechaza cualquier borrado de
una fila de menos de 4 años**, y los `UPDATE` siguen prohibidos siempre, incluso
durante una purga. Cada ejecución queda anotada en la tabla `retention_purges` con
la fecha de corte y el número de filas eliminadas: eso es la prueba de que el
borrado fue lícito, porque lo borrado ya no se puede mostrar.

Convendría programarla mensualmente (cron en el host o un servicio más en el
compose); no se ha automatizado a propósito, porque borrar registros de jornada
es una decisión que merece revisarse antes de dejarla en automático.

## Antes de abrir al público

1. **Genera el `SESSION_SECRET`** (la app se niega a arrancar en producción con un
   valor de ejemplo):
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
2. **Configura el SMTP.** Sin él no salen las invitaciones ni los enlaces de
   restablecimiento de contraseña, y en producción la app tampoco arranca.
   Compruébalo desde el panel de administración: la pantalla de Empleados avisa
   en rojo si el correo no está operativo.
3. **Aplica las migraciones** (`docker compose exec app node src/db/migrate.js`).

## Notas de seguridad

- La base de datos NO expone puertos a internet (red interna).
- La app corre como usuario no-root y solo es accesible vía Caddy (HTTPS).
- Cookies `Secure` activadas (`COOKIE_SECURE=true`) — exige HTTPS.
- Revisa los logs: `docker compose logs -f app` y `docker compose logs -f caddy`.
