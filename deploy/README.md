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

Los registros deben conservarse 4 años. Programa un dump diario con cron:

```bash
# /etc/cron.d/fichaje-backup  (todos los días a las 03:30)
30 3 * * * root cd /ruta/deploy && docker compose exec -T db \
  pg_dump -U fichaje fichaje | gzip > backups/fichaje_$(date +\%Y\%m\%d).sql.gz
```

- Conserva los dumps al menos **4 años** y, idealmente, réplicalos fuera del VPS.
- Prueba la restauración periódicamente:
  `gunzip -c backup.sql.gz | docker compose exec -T db psql -U fichaje fichaje`

## Notas de seguridad

- La base de datos NO expone puertos a internet (red interna).
- La app corre como usuario no-root y solo es accesible vía Caddy (HTTPS).
- Cookies `Secure` activadas (`COOKIE_SECURE=true`) — exige HTTPS.
- Revisa los logs: `docker compose logs -f app` y `docker compose logs -f caddy`.
