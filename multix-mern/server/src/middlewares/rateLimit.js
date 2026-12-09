import rateLimit from 'express-rate-limit';
import env from '../config/env.js';

const skip = () => env.NODE_ENV === 'test';

function make({ windowMs, max, message, keyGenerator }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, res) =>
      res.status(429).json({
        success: false,
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: message || 'Too many requests. Try again later.',
        },
      }),
  });
}

export const globalLimiter = make({ windowMs: 15 * 60 * 1000, max: 600 });
export const loginLimiter = make({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Too many sign-in attempts. Please wait and try again.',
});
export const otpLimiter = make({
  windowMs: 60 * 60 * 1000,
  max: 8,
  message: 'Too many code requests. Please wait before requesting another.',
});
export const otpVerifyLimiter = make({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many verification attempts. Please request a new code later.',
});
export const feedbackLimiter = make({ windowMs: 60 * 60 * 1000, max: 10 });
export const redeemLimiter = make({ windowMs: 60 * 60 * 1000, max: 15 });
export const adminLoginLimiter = make({
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: 'Too many admin sign-in attempts. Please wait.',
});
export const sessionLimiter = make({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many session requests. Please wait and try again.',
});
export const passwordChangeLimiter = make({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password change attempts. Please wait and try again.',
  keyGenerator: (req) => String(req.user?._id || req.ip),
});
export const publicWriteLimiter = make({ windowMs: 60 * 60 * 1000, max: 30 });
export const translateLimiter = make({
  windowMs: 60 * 1000,
  max: env.TRANSLATE_RATE_LIMIT_PER_MIN,
  message: 'Too many translation requests. Please slow down and try again.',
  keyGenerator: (req) => String(req.user?._id || req.ip),
});
