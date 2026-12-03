import { User } from '../models/User.js';
import { Plan } from '../models/Plan.js';
import { AdPromo } from '../models/AdPromo.js';
import { Feedback } from '../models/Feedback.js';
import { Release } from '../models/Release.js';
import { ConnectedAccount } from '../models/ConnectedAccount.js';
import { InviteCode } from '../models/InviteCode.js';
import { AuditLog } from '../models/AuditLog.js';

export async function adminStats() {
  const now = new Date();
  const [
    totalUsers,
    activeSubscriptions,
    activeAds,
    planCount,
    recentFeedback,
    recentAudit,
    releaseCount,
    accountCount,
    unusedInviteCodes,
  ] = await Promise.all([
    User.countDocuments({ role: 'user' }),
    User.countDocuments({ planSlug: { $nin: ['basic', 'free'] }, subscriptionExpiresAt: { $gt: now } }),
    AdPromo.countDocuments({ active: true }),
    Plan.countDocuments({ active: true }),
    Feedback.find().sort({ createdAt: -1 }).limit(5).lean(),
    AuditLog.find().sort({ createdAt: -1 }).limit(8).lean(),
    Release.countDocuments(),
    ConnectedAccount.countDocuments(),
    InviteCode.countDocuments({ isUsed: false }),
  ]);

  return {
    totalUsers,
    activeSubscriptions,
    activeAds,
    planCount,
    releaseCount,
    accountCount,
    unusedInviteCodes,
    recentFeedback,
    recentAudit,
    system: {
      status: 'operational',
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      timestamp: now,
    },
  };
}
