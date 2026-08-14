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

> **Esto no sustituye a una copia externa.** Los volcados viven en el mismo VPS:
> protegen de un borrado accidental o de la corrupción de la base, no de perder
> el servidor. Replica `deploy/backups/` fuera (rsync, S3, Backblaze…) y prueba
> la restauración al menos una vez:
>
> ```bash
> gunzip -c backups/fichaje_XXXX.sql.gz | docker compose exec -T db psql -U fichaje fichaje
> ```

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
