import mongoose from 'mongoose';
import { InviteCode } from '../models/InviteCode.js';
import { Plan } from '../models/Plan.js';
import { User } from '../models/User.js';
import { badRequest, conflict, notFound } from '../utils/AppError.js';
import { ensurePlan } from './authService.js';

function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

async function redeemWithin(userId, { code, durationMonths }, dbSession) {
  const normalizedCode = code.toUpperCase();
  const now = new Date();

  const invite = await InviteCode.findOne({ code: normalizedCode }).session(dbSession);
  if (!invite) throw notFound('Invite code not found');
  if (invite.isUsed) throw conflict('This invite code has already been used');
  if (invite.expiresAt && invite.expiresAt.getTime() <= now.getTime()) {
    throw badRequest('This invite code has expired');
  }

  const plan = await Plan.findOne({ slug: invite.planSlug }).session(dbSession);
  if (!plan || !plan.active) throw badRequest('The plan for this invite code is unavailable');

  const user = await User.findById(userId).session(dbSession);
  if (!user) throw notFound('User not found');

  const claimed = await InviteCode.findOneAndUpdate(
    {
      _id: invite._id,
      isUsed: false,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    },
    { $set: { isUsed: true, usedBy: user._id, usedAt: now } },
    { new: true, session: dbSession }
  );

  if (!claimed) {
    const current = await InviteCode.findById(invite._id).session(dbSession);
    if (!current) throw notFound('Invite code not found');
    if (current.isUsed) throw conflict('This invite code has already been used');
    throw badRequest('This invite code has expired');
  }

  const nowMs = now.getTime();
  const activeSamePlan =
    user.planSlug === plan.slug &&
    user.subscriptionExpiresAt &&
    user.subscriptionExpiresAt.getTime() > nowMs;
  const currentExpiry = activeSamePlan ? user.subscriptionExpiresAt.getTime() : nowMs;

  user.planSlug = plan.slug;
  user.subscriptionExpiresAt = addDays(new Date(currentExpiry), durationMonths * 30);

  try {
    await user.save({ session: dbSession });
  } catch (error) {
    if (!dbSession) {
      await InviteCode.updateOne(
        { _id: claimed._id, isUsed: true },
        { $set: { isUsed: false, usedBy: null, usedAt: null } }
      ).catch(() => {});
    }
    throw error;
  }

  return { user, plan, invite: claimed };
}

export async function redeemInvite(userId, payload) {
  const mongoSession = await mongoose.startSession();
  try {
    let result;
    await mongoSession.withTransaction(async () => {
      result = await redeemWithin(userId, payload, mongoSession);
    });
    return result;
  } catch (error) {
    const message = String(error?.message || '');
    if (message.includes('Transaction numbers are only allowed')) {
      return redeemWithin(userId, payload, null);
    }
    throw error;
  } finally {
    await mongoSession.endSession();
  }
}

export async function getSubscription(user) {
  await ensurePlan(user);
  const plan = await Plan.findOne({ slug: user.planSlug });
  return { planSlug: user.planSlug, expiresAt: user.subscriptionExpiresAt, plan };
}
