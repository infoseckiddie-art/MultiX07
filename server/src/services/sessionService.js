import { AuthSession } from '../models/AuthSession.js';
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

export async function revokeAllOtherSessions(userId, currentSessionId) {
  await AuthSession.updateMany(
    { user: userId, _id: { $ne: currentSessionId }, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}
