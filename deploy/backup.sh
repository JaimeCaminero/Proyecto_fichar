#!/bin/sh
# ============================================================================
# Copia de seguridad diaria — retención legal de 4 años
#
# La normativa obliga a conservar el registro de jornada 4 años. Un cron a mano
# escrito en un README no es una garantía: si nadie lo configura, no hay copias.
# Este script lo hace el propio compose (servicio `backup`), así que las copias
# empiezan a hacerse en cuanto se levanta el stack.
#
# Qué hace cada noche:
#   1. Volcado comprimido de toda la base de datos.
#   2. Verifica que el volcado no está vacío ni corrupto (gzip -t).
#   3. Borra los volcados de más de RETENTION_DAYS (por defecto 1500 días
#      ≈ 4 años y un mes de margen).
#
# IMPORTANTE: esto protege de un fallo del disco o de un borrado accidental,
# NO de la pérdida del VPS entero. Replica /backups fuera del servidor.
# ============================================================================
set -eu

DEST="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-1500}"
STAMP="$(date +%Y%m%d_%H%M%S)"
FILE="$DEST/fichaje_$STAMP.sql.gz"

log() { echo "[backup $(date -Iseconds)] $*"; }

mkdir -p "$DEST"

log "Volcando $POSTGRES_DB desde $PGHOST…"
pg_dump --no-owner --no-privileges | gzip -9 > "$FILE"

# Un volcado truncado es peor que ninguno: da falsa sensación de seguridad.
if ! gzip -t "$FILE"; then
  log "ERROR: el volcado está corrupto, se descarta"
  rm -f "$FILE"
  exit 1
fi

SIZE="$(wc -c < "$FILE")"
if [ "$SIZE" -lt 1024 ]; then
  log "ERROR: el volcado pesa solo $SIZE bytes, se descarta"
  rm -f "$FILE"
  exit 1
fi

log "OK: $FILE ($SIZE bytes)"

DELETED="$(find "$DEST" -name 'fichaje_*.sql.gz' -type f -mtime "+$RETENTION_DAYS" -print -delete | wc -l)"
log "Copias eliminadas por antigüedad (> $RETENTION_DAYS días): $DELETED"
log "Copias conservadas: $(find "$DEST" -name 'fichaje_*.sql.gz' -type f | wc -l)"
