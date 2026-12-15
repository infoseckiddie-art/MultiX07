import { User } from '../models/User.js';
import {
  registerUser,
  loginUser,
  refreshSession,
  logoutSession,
  ensurePlan,
} from '../services/authService.js';
import { requestOtp, verifyOtp, signPurposeToken, verifyPurposeToken } from '../services/otpService.js';
import { badRequest, unauthorized } from '../utils/AppError.js';
import { ok, created } from '../utils/response.js';
import {
  ACCESS_COOKIE,
  ADMIN_ACCESS_COOKIE,
  cookieNameForRole,
  refreshCookieOptions,
  clearCookieOptions,
} from '../utils/tokens.js';
import { audit } from '../utils/audit.js';
import bcrypt from 'bcryptjs';
import { Plan } from '../models/Plan.js';
import { revokeAllSessions } from '../services/sessionService.js';

function publicUser(user) {
  return {
    id: user._id,
    username: user.username,
    email: user.email,
    role: user.role,
    inviteCode: user.inviteCode,
    planSlug: user.planSlug,
    subscriptionExpiresAt: user.subscriptionExpiresAt,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export async function requestRegisterOtp(req, res) {
  const { email } = req.body;
  const exists = await User.exists({ email });
  if (!exists) {
    await requestOtp({ email, purpose: 'register', ip: req.ip });
  }
  return ok(res, {
    email,
    message: 'If this email is available, a verification code has been sent.',
  });
}

export async function verifyRegisterOtp(req, res) {
  const { email, otp } = req.body;
  await verifyOtp({ email, purpose: 'register', otp });
  const registrationToken = signPurposeToken({ purpose: 'register', email }, '20m');
  return ok(res, { registrationToken });
}

export async function register(req, res) {
  const user = await registerUser(req.body);
  const { session, accessToken, refreshToken, cookieName } = await loginUser({
    email: user.email,
    password: req.body.password,
    req,
  });
  res.cookie(cookieName, refreshToken, refreshCookieOptions());
  await audit(req, { action: 'auth.register', targetType: 'user', targetId: user._id });
  return created(res, { user: publicUser(user), accessToken, sessionId: session._id });
}

export async function login(req, res) {
  const { user, accessToken, refreshToken, cookieName } = await loginUser({
    email: req.body.email,
    password: req.body.password,
    req,
  });
  res.cookie(cookieName, refreshToken, refreshCookieOptions());
  await audit(req, { action: 'auth.login', targetType: 'user', targetId: user._id });
  return ok(res, { user: publicUser(user), accessToken });
}

export async function refresh(req, res) {
  const cookies = req.cookies || {};
  const candidates = [
    { name: ACCESS_COOKIE, token: cookies[ACCESS_COOKIE] },
    { name: ADMIN_ACCESS_COOKIE, token: cookies[ADMIN_ACCESS_COOKIE] },
  ];

  let lastError;
  for (const { token } of candidates) {
    if (!token) continue;
    try {
      const result = await refreshSession({ token, req });
      const activeCookies = new Set([cookieNameForRole(result.user.role)]);
      for (const candidate of candidates) {
        if (candidate.token) activeCookies.add(candidate.name);
      }
      for (const cookieName of activeCookies) {
        res.cookie(cookieName, result.refreshToken, refreshCookieOptions());
      }
      return ok(res, { user: publicUser(result.user), accessToken: result.accessToken });
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || unauthorized('Session expired. Please sign in again.');
}

export async function logout(req, res) {
  const token = req.cookies?.[ACCESS_COOKIE] || req.cookies?.[ADMIN_ACCESS_COOKIE];
  await logoutSession({ token, req });
  res.clearCookie(ACCESS_COOKIE, clearCookieOptions());
  res.clearCookie(ADMIN_ACCESS_COOKIE, clearCookieOptions());
  return ok(res, { loggedOut: true });
}

export async function me(req, res) {
  await ensurePlan(req.user);
  const plan = await Plan.findOne({ slug: req.user.planSlug });
  return ok(res, { user: publicUser(req.user), plan });
}

export async function forgotPassword(req, res) {
  const { email } = req.body;
  const user = await User.findOne({ email });
  if (user) {
    await requestOtp({ email, purpose: 'reset_password', ip: req.ip });
  }
  return ok(res, {
    message: 'If an account exists for that email, a reset code has been sent.',
  });
}

export async function verifyResetOtp(req, res) {
  const { email, otp } = req.body;
  const user = await User.findOne({ email });
  if (!user) throw badRequest('That code is invalid or has expired. Request a new one.');
  await verifyOtp({ email, purpose: 'reset_password', otp });
  const resetToken = signPurposeToken({ purpose: 'reset_password', email }, '15m');
  return ok(res, { resetToken });
}

export async function resetPassword(req, res) {
  const { resetToken, password } = req.body;
  const payload = verifyPurposeToken(resetToken, 'reset_password');
  const user = await User.findOne({ email: payload.email }).select('+passwordHash');
  if (!user) throw badRequest('This verification has expired. Please start again.');

  user.passwordHash = await bcrypt.hash(password, 12);
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  await user.save();
  await revokeAllSessions(user._id);
  await audit(req, { action: 'auth.password_reset', targetType: 'user', targetId: user._id });
  return ok(res, { message: 'Your password has been updated. Please sign in.' });
}

export { publicUser };
