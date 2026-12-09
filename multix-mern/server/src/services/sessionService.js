import { AuthSession } from '../models/AuthSession.js';
import { DesktopSession } from '../models/DesktopSession.js';
import { notFound } from '../utils/AppError.js';

export async function listSessions(userId, currentSessionId) {
  const sessions = await AuthSession.find({
    user: userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastActiveAt: -1 })
    .lean();

  return sessions.map((session) => ({
    id: session._id,
    userAgent: session.userAgent || 'Unknown device',
    ip: session.ip,
    lastActiveAt: session.lastActiveAt,
    createdAt: session.createdAt,
    current: String(session._id) === String(currentSessionId),
  }));
}

export async function revokeSession(userId, sessionId) {
  const session = await AuthSession.findOne({ _id: sessionId, user: userId });
  if (!session) throw notFound('Session not found');
  session.revokedAt = new Date();
  await session.save();
  return { id: session._id };
}

export async function revokeAllSessions(userId, keepSessionId = null) {
  const authFilter = { user: userId, revokedAt: null };
  if (keepSessionId) authFilter._id = { $ne: keepSessionId };
  const revokedAt = new Date();
  await Promise.all([
    AuthSession.updateMany(authFilter, { $set: { revokedAt } }),
    DesktopSession.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt } }),
  ]);
}

export async function revokeAllOtherSessions(userId, currentSessionId) {
  await revokeAllSessions(userId, currentSessionId);
}
