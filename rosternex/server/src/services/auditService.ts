import { AuditLog } from '../models/Audit.js';
import type { AuthUser } from '../middleware/auth.js';

export async function audit(
  actor: AuthUser | undefined,
  action: string,
  entity: string,
  entityId: string,
  before: unknown = null,
  after: unknown = null,
  metadata: unknown = null
): Promise<void> {
  try {
    await AuditLog.create({
      actor: actor?.id ?? null,
      actorEmail: actor?.email ?? 'system',
      action,
      entity,
      entityId,
      before,
      after,
      metadata,
    });
  } catch (err) {
    console.error('[audit] failed to write log', err);
  }
}
