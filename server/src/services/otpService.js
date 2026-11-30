import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import { OtpToken } from '../models/OtpToken.js';
import { OtpRateLimit } from '../models/OtpRateLimit.js';
import { sendOtpEmail } from '../config/mailer.js';
import { generateOtp } from '../utils/ids.js';
import { badRequest, tooMany } from '../utils/AppError.js';

const OTP_WINDOW_MS = 15 * 60 * 1000;
const OTP_MAX_PER_WINDOW = 5;

async function bumpRateLimit(key) {
  const now = new Date();
  let entry = await OtpRateLimit.findOne({ key });
  if (!entry || entry.windowStart.getTime() + OTP_WINDOW_MS < now.getTime()) {
    entry = await OtpRateLimit.findOneAndUpdate(
      { key },
      { key, count: 1, windowStart: now, expiresAt: new Date(now.getTime() + OTP_WINDOW_MS * 2) },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return entry;
  }
  entry.count += 1;
  await entry.save();
  return entry;
}

export async function requestOtp({ email, purpose, ip }) {
  const emailKey = `email:${purpose}:${email}`;
  const ipKey = `ip:${purpose}:${ip || 'unknown'}`;

  const [emailLimit, ipLimit] = await Promise.all([bumpRateLimit(emailKey), bumpRateLimit(ipKey)]);
  if (emailLimit.count > OTP_MAX_PER_WINDOW || ipLimit.count > OTP_MAX_PER_WINDOW * 2) {
    throw tooMany('Too many code requests. Please wait before trying again.');
  }

  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + env.OTP_TTL_MINUTES * 60000);

  await OtpToken.updateMany(
    { email, purpose, usedAt: null },
    { $set: { usedAt: new Date() } }
  );
  await OtpToken.create({ email, purpose, otpHash, expiresAt });

  await sendOtpEmail({ to: email, otp, purpose });
  return { expiresInMinutes: env.OTP_TTL_MINUTES };
}

export async function verifyOtp({ email, purpose, otp }) {
  const token = await OtpToken.findOne({
    email,
    purpose,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  if (!token) throw badRequest('That code is invalid or has expired. Request a new one.');
  if (token.attempts >= env.OTP_MAX_ATTEMPTS) {
    throw tooMany('Too many incorrect attempts. Request a new code.');
  }

  const matches = await bcrypt.compare(otp, token.otpHash);
  if (!matches) {
    token.attempts += 1;
    await token.save();
    throw badRequest('That code is incorrect. Please check and try again.');
  }

  token.usedAt = new Date();
  await token.save();
  return token;
}

export function signPurposeToken(payload, ttl = '15m') {
  return jwt.sign({ ...payload, type: 'purpose' }, env.JWT_ACCESS_SECRET, { expiresIn: ttl });
}

export function verifyPurposeToken(token, expectedPurpose) {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
    if (payload.type !== 'purpose' || payload.purpose !== expectedPurpose) {
      throw new Error('Invalid purpose token');
    }
    return payload;
  } catch {
    throw badRequest('This verification has expired. Please start again.');
  }
}
