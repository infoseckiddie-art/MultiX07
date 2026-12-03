import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import { AuthSession } from '../models/AuthSession.js';
import { sha256, randomToken } from './ids.js';
import { parseDuration } from './duration.js';

export const ACCESS_COOKIE = 'mx_refresh';
export const ADMIN_ACCESS_COOKIE = 'mx_admin_refresh';

export function accessTtlMs() {
  return parseDuration(env.ACCESS_TOKEN_TTL, 15 * 60000);
}

export function refreshTtlMs() {
  return parseDuration(env.REFRESH_TOKEN_TTL, 7 * 86400000);
}

export function desktopTtlMs() {
  return parseDuration(env.DESKTOP_TOKEN_TTL, 30 * 86400000);
}

export function signDesktopToken(user, session) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      sid: session._id.toString(),
      jti: session.jti,
      deviceIdHash: session.deviceIdHash,
      type: 'desktop',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.DESKTOP_TOKEN_TTL }
  );
}

export function verifyDesktopToken(token) {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (payload.type !== 'desktop') throw new jwt.JsonWebTokenError('Wrong token type');
  return payload;
}

export function signAccessToken(user, session) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, sid: session._id.toString(), type: 'access' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.ACCESS_TOKEN_TTL }
  );
}

export function signRefreshToken(user, session, jti) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      sid: session._id.toString(),
      jti,
      type: 'refresh',
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.REFRESH_TOKEN_TTL }
  );
}

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (payload.type !== 'access') throw new jwt.JsonWebTokenError('Wrong token type');
  return payload;
}

export function verifyRefreshToken(token) {
  const payload = jwt.verify(token, env.JWT_REFRESH_SECRET);
  if (payload.type !== 'refresh') throw new jwt.JsonWebTokenError('Wrong token type');
  return payload;
}

export async function createSession(user, req) {
  const jti = randomToken(24);
  const session = await AuthSession.create({
    user: user._id,
    jti,
    refreshTokenHash: sha256(jti),
    userAgent: String(req.get('user-agent') || '').slice(0, 300),
    ip: req.ip || '',
    lastActiveAt: new Date(),
    expiresAt: new Date(Date.now() + refreshTtlMs()),
  });
  const accessToken = signAccessToken(user, session);
  const rotatedRefresh = signRefreshToken(user, session, jti);
  session.refreshTokenHash = sha256(rotatedRefresh);
  await session.save();
  return { session, accessToken, refreshToken: rotatedRefresh };
}

export async function rotateSession(session, user, req) {
  const jti = randomToken(24);
  const refreshToken = signRefreshToken(user, session, jti);
  session.jti = jti;
  session.refreshTokenHash = sha256(refreshToken);
  session.lastActiveAt = new Date();
  session.expiresAt = new Date(Date.now() + refreshTtlMs());
  if (req) session.ip = req.ip || session.ip;
  await session.save();
  return { session, accessToken: signAccessToken(user, session), refreshToken };
}

export function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
    maxAge: refreshTtlMs(),
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function clearCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function cookieNameForRole(role) {
  return role === 'admin' ? ADMIN_ACCESS_COOKIE : ACCESS_COOKIE;
}
