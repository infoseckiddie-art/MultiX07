import jwt from 'jsonwebtoken';
import { DesktopSession } from '../models/DesktopSession.js';
import { User } from '../models/User.js';
import { ensurePlan } from '../services/authService.js';
import { unauthorized, forbidden } from '../utils/AppError.js';
import { verifyDesktopToken } from '../utils/tokens.js';

export async function requireDesktopAuth(req, _res, next) {
  try {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw unauthorized('Desktop session required');

    const payload = verifyDesktopToken(token);
    const session = await DesktopSession.findOne({
      _id: payload.sid,
      jti: payload.jti,
      deviceIdHash: payload.deviceIdHash,
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw unauthorized('Desktop session has expired. Please activate again.');
    }

    const user = await User.findById(payload.sub);
    if (!user) throw unauthorized('Account no longer exists');
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw forbidden('This account is temporarily locked. Please try again later.');
    }

    await ensurePlan(user);

    session.lastActiveAt = new Date();
    await session.save();

    req.user = user;
    req.desktopSession = session;
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return next(unauthorized('Desktop session expired'));
    }
    if (error instanceof jwt.JsonWebTokenError) {
      return next(unauthorized('Invalid desktop session token'));
    }
    next(error);
  }
}

export default requireDesktopAuth;
