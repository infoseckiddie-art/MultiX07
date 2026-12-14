import env from '../config/env.js';
import { Plan } from '../models/Plan.js';
import { redeemInvite, getSubscription } from '../services/subscriptionService.js';
import { ok } from '../utils/response.js';
import { audit } from '../utils/audit.js';
import { publicUser } from './authController.js';

export async function getMine(req, res) {
  const subscription = await getSubscription(req.user);
  return ok(res, { ...subscription, user: publicUser(req.user) });
}

export async function redeem(req, res) {
  const result = await redeemInvite(req.user._id, req.body);
  await audit(req, {
    action: 'subscription.redeem',
    targetType: 'invite_code',
    targetId: result.invite._id,
    metadata: { planSlug: result.plan.slug, durationDays: result.invite.durationDays },
  });
  return ok(res, {
    user: publicUser(result.user),
    plan: result.plan,
    subscriptionExpiresAt: result.user.subscriptionExpiresAt,
    expiresAt: result.user.subscriptionExpiresAt,
  });
}

export async function contact(req, res) {
  const plans = await Plan.find({ active: true }).sort({ sortOrder: 1 }).lean();
  return ok(res, {
    telegramUsername: env.TELEGRAM_USERNAME,
    telegramUrl: `https://t.me/${env.TELEGRAM_USERNAME}`,
    plans,
  });
}
