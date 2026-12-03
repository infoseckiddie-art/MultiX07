import { AuditLog } from '../models/AuditLog.js';

export async function audit(req, { action, targetType, targetId, metadata, actorRole }) {
  try {
    await AuditLog.create({
      actor: req.user?._id || null,
      actorRole: actorRole || req.user?.role || 'anonymous',
      action,
      targetType: targetType || '',
      targetId: targetId ? String(targetId) : '',
      ip: req.ip || '',
      userAgent: String(req.get('user-agent') || '').slice(0, 300),
      metadata: metadata || {},
    });
  } catch {
    // Audit logging must never break the request path.
  }
}
