import jwt from 'jsonwebtoken';
import { AuthSession } from '../models/AuthSession.js';
import { User } from '../models/User.js';
import { unauthorized, forbidden } from '../utils/AppError.js';
import { verifyAccessToken } from '../utils/tokens.js';

export async function requireAuth(req, _res, next) {
  try {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw unauthorized();

    const payload = verifyAccessToken(token);
    const session = await AuthSession.findById(payload.sid);
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw unauthorized('Session has expired. Please sign in again.');
    }

    const user = await User.findById(payload.sub);
    if (!user) throw unauthorized('Account no longer exists');
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw forbidden('This account is temporarily locked. Please try again later.');
    }

    session.lastActiveAt = new Date();
    await session.save();

    req.user = user;
    req.session = session;
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return next(unauthorized('Access token expired'));
    }
    if (error instanceof jwt.JsonWebTokenError) {
      return next(unauthorized('Invalid access token'));
    }
    next(error);
  }
}

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== 'admin') return next(forbidden('Admin access required'));
  return next();
}
