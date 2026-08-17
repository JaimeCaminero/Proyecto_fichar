#!/bin/sh
# ============================================================================
# Réplica de las copias de seguridad FUERA del servidor
#
# Los volcados diarios viven en el mismo VPS que la base de datos. Eso protege de
# un borrado accidental o de la corrupción de una tabla, pero NO de perder la
# máquina: un disco que muere, una cuenta suspendida o un ransomware se llevan el
# registro de jornada de los últimos 4 años, que es justo lo que la ley obliga a
# poder presentar.
#
# Se usa rclone porque con la misma configuración vale para S3, Backblaze B2,
# Google Drive, SFTP y una veintena más de destinos.
#
# Variables:
#   OFFSITE_REMOTE   destino, p. ej. "s3remoto:mi-bucket/fichaje". Vacío = desactivado.
#   OFFSITE_AT       hora diaria de subida (HH:MM, UTC)
#
# Se usa `copy` y no `sync`: `sync` borra en el destino lo que ya no está en el
# origen, así que una purga local o un borrado malicioso se propagaría. Con `copy`
# el destino solo crece, y la retención remota se gestiona en el proveedor
# (versionado y reglas de ciclo de vida del bucket).
# ============================================================================
set -eu

DEST="${BACKUP_DIR:-/backups}"

log() { echo "[offsite $(date -Iseconds)] $*"; }

if [ -z "${OFFSITE_REMOTE:-}" ]; then
  log "OFFSITE_REMOTE sin definir: la réplica externa está DESACTIVADA."
  log "AVISO: las copias solo existen en este servidor. Ver deploy/README.md."
  exit 0
fi

if [ ! -d "$DEST" ] || [ -z "$(ls -A "$DEST" 2>/dev/null)" ]; then
  log "No hay copias todavía en $DEST; nada que replicar."
  exit 0
fi

log "Replicando $DEST -> $OFFSITE_REMOTE"
rclone copy "$DEST" "$OFFSITE_REMOTE" \
  --include 'fichaje_*.sql.gz' \
  --transfers 2 \
  --retries 3 \
  --stats-one-line \
  --stats 60s

# Se comprueba que el destino tiene al menos tantas copias como el origen: si la
# subida falla en silencio, esto lo delata.
LOCAL_COUNT="$(find "$DEST" -name 'fichaje_*.sql.gz' -type f | wc -l)"
REMOTE_COUNT="$(rclone lsf "$OFFSITE_REMOTE" --include 'fichaje_*.sql.gz' 2>/dev/null | wc -l)"

log "Copias locales: $LOCAL_COUNT · en destino: $REMOTE_COUNT"
if [ "$REMOTE_COUNT" -lt "$LOCAL_COUNT" ]; then
  log "ERROR: en el destino hay menos copias que en local. Revisa la configuración."
  exit 1
fi

log "OK: réplica al día."
