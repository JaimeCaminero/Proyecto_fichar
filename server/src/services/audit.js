/**
 * Registro de auditoría. Toda acción sensible deja huella aquí.
 * La tabla audit_logs es append-only (triggers en BD).
 */
export async function audit(client, {
  orgId = null,
  actorUserId = null,
  targetUserId = null,
  action,
  entity = null,
  entityId = null,
  oldValue = null,
  newValue = null,
  reason = null,
}) {
  await client.query(
    `INSERT INTO audit_logs
       (org_id, actor_user_id, target_user_id, action, entity, entity_id, old_value, new_value, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      orgId,
      actorUserId,
      targetUserId,
      action,
      entity,
      entityId,
      oldValue ? JSON.stringify(oldValue) : null,
      newValue ? JSON.stringify(newValue) : null,
      reason,
    ]
  );
}
