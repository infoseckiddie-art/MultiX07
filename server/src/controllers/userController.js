import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { requestOtp, verifyOtp } from '../services/otpService.js';
import { listSessions, revokeSession, revokeAllOtherSessions } from '../services/sessionService.js';
import { ensurePlan } from '../services/authService.js';
import { badRequest, conflict } from '../utils/AppError.js';
import { ok } from '../utils/response.js';
import { audit } from '../utils/audit.js';
import { publicUser } from './authController.js';

export async function updateProfile(req, res) {
  const { username } = req.body;
  if (username && username !== req.user.username) {
    const taken = await User.exists({ username, _id: { $ne: req.user._id } });
    if (taken) throw conflict('That username is already taken');
    req.user.username = username;
    await req.user.save();
  }
  await audit(req, { action: 'user.profile_update', targetType: 'user', targetId: req.user._id });
  return ok(res, { user: publicUser(req.user) });
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash');
  const matches = await user.comparePassword(currentPassword);
  if (!matches) throw badRequest('Your current password is incorrect');

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();
  await revokeAllOtherSessions(user._id, req.session._id);
  await audit(req, { action: 'user.password_change', targetType: 'user', targetId: user._id });
  return ok(res, { message: 'Password updated. Other sessions have been signed out.' });
}

export async function requestEmailChange(req, res) {
  const { email, currentPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash');
  const matches = await user.comparePassword(currentPassword);
  if (!matches) throw badRequest('Your current password is incorrect');
  if (email === user.email) throw badRequest('That is already your email address');
  const taken = await User.exists({ email, _id: { $ne: user._id } });
  if (taken) throw conflict('An account with this email already exists');

  const result = await requestOtp({ email, purpose: 'change_email', ip: req.ip });
  return ok(res, { email, ...result });
}

export async function verifyEmailChange(req, res) {
  const { email, otp } = req.body;
  if (email === req.user.email) throw badRequest('That is already your email address');
  const taken = await User.exists({ email, _id: { $ne: req.user._id } });
  if (taken) throw conflict('An account with this email already exists');

  await verifyOtp({ email, purpose: 'change_email', otp });
  req.user.email = email;
  req.user.emailVerified = true;
  req.user.emailVerifiedAt = new Date();
  await req.user.save();
  await audit(req, { action: 'user.email_change', targetType: 'user', targetId: req.user._id });
  return ok(res, { user: publicUser(req.user) });
}

export async function getSessions(req, res) {
  const sessions = await listSessions(req.user._id, req.session._id);
  return ok(res, sessions);
}

export async function deleteSession(req, res) {
  await revokeSession(req.user._id, req.params.id);
  await audit(req, {
    action: 'user.session_revoke',
    targetType: 'session',
    targetId: req.params.id,
  });
  return ok(res, { revoked: true });
}

export async function getProfile(req, res) {
  await ensurePlan(req.user);
  return ok(res, { user: publicUser(req.user) });
}
