import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { AuthSession } from '../models/AuthSession.js';
import { Plan } from '../models/Plan.js';
import { generateInviteCode, sha256 } from '../utils/ids.js';
import { badRequest, conflict, unauthorized, forbidden } from '../utils/AppError.js';
import { verifyPurposeToken } from './otpService.js';
import {
  createSession,
  rotateSession,
  verifyRefreshToken,
  cookieNameForRole,
  clearCookieOptions,
} from '../utils/tokens.js';

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;

export async function ensurePlan(user) {
  if (!user) return user;

  const isFreePlan = user.planSlug === 'basic' || user.planSlug === 'free';
  if (isFreePlan) {
    // Free plans must never carry a paid expiry date.
    if (user.subscriptionExpiresAt) {
      user.subscriptionExpiresAt = null;
      await user.save();
    }
    return user;
  }

  // A null expiry on a paid plan is an intentional lifetime subscription.
  if (!user.subscriptionExpiresAt) return user;
  if (user.subscriptionExpiresAt.getTime() > Date.now()) return user;

  // Expired paid subscriptions fall back to Basic and drop the stale expiry.
  user.planSlug = 'basic';
  user.subscriptionExpiresAt = null;
  await user.save();
  return user;
}

export async function getPlanForUser(user) {
  await ensurePlan(user);
  return Plan.findOne({ slug: user.planSlug });
}

export async function registerUser({ username, email, password, registrationToken }) {
  const payload = verifyPurposeToken(registrationToken, 'register');
  if (payload.email !== email) throw badRequest('Verification does not match this email');

  const existing = await User.findOne({ $or: [{ email }, { username }] });
  if (existing) {
    if (existing.email === email) throw conflict('An account with this email already exists');
    throw conflict('That username is already taken');
  }

  const passwordHash = await bcrypt.hash(password, 12);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const user = await User.create({
        username,
        email,
        passwordHash,
        inviteCode: generateInviteCode(12),
        emailVerified: true,
        emailVerifiedAt: new Date(),
        planSlug: 'basic',
      });
      return user;
    } catch (error) {
      if (error?.code === 11000 && error.keyPattern?.inviteCode) continue;
      throw error;
    }
  }
  throw conflict('Could not create a unique invite code. Please try again.');
}

export async function loginUser({ email, password, req, requireAdmin = false }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) throw unauthorized('Email or password is incorrect');

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw forbidden('This account is temporarily locked. Please try again later.');
  }

  const matches = await user.comparePassword(password);
  if (!matches) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= MAX_FAILED) {
      user.lockedUntil = new Date(Date.now() + LOCK_MS);
      user.failedLoginAttempts = 0;
    }
    await user.save();
    throw unauthorized('Email or password is incorrect');
  }

  if (requireAdmin && user.role !== 'admin') {
    throw forbidden('Admin access required');
  }

  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  user.lastLoginAt = new Date();
  await ensurePlan(user);
  await user.save();

  const { session, accessToken, refreshToken } = await createSession(user, req);
  return { user, session, accessToken, refreshToken, cookieName: cookieNameForRole(user.role) };
}

export async function refreshSession({ token, req, requireAdmin = false }) {
  if (!token) throw unauthorized('Session expired. Please sign in again.');
  const payload = verifyRefreshToken(token);
  if (requireAdmin && payload.role !== 'admin') throw forbidden('Admin access required');

  const session = await AuthSession.findOne({ _id: payload.sid, jti: payload.jti });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    throw unauthorized('Session expired. Please sign in again.');
  }
  if (session.refreshTokenHash !== sha256(token)) {
    session.revokedAt = new Date();
    await session.save();
    throw unauthorized('Session has been revoked. Please sign in again.');
  }

  const user = await User.findById(payload.sub);
  if (!user) throw unauthorized('Account no longer exists');
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw forbidden('This account is temporarily locked. Please try again later.');
  }
  if (requireAdmin && user.role !== 'admin') throw forbidden('Admin access required');
  await ensurePlan(user);

  const rotated = await rotateSession(session, user, req);
  return { user, ...rotated, cookieName: cookieNameForRole(user.role) };
}

export async function logoutSession({ token }) {
  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      await AuthSession.updateOne(
        { _id: payload.sid },
        { $set: { revokedAt: new Date() } }
      );
    } catch {
      // Clearing the cookie is enough when the token is already invalid.
    }
  }
  return { loggedOut: true };
}

export function clearCookieFor(res, cookieName) {
  res.clearCookie(cookieName, clearCookieOptions());
}
