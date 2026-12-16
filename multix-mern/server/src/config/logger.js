import pino from 'pino';
import env from './env.js';

const defaultLevel =
  env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug';

const logger = pino({
  level: env.LOG_LEVEL || defaultLevel,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'res.headers["set-cookie"]',
      'headers.authorization',
      'headers.cookie',
      'authorization',
      'cookie',
      'password',
      '*.password',
      '*.*.password',
      'req.body.password',
      'req.body.currentPassword',
      'req.body.newPassword',
      'passwordHash',
      '*.passwordHash',
      '*.*.passwordHash',
      'token',
      '*.token',
      '*.*.token',
      'accessToken',
      '*.accessToken',
      'refreshToken',
      '*.refreshToken',
      'jwt',
      '*.jwt',
      'otp',
      '*.otp',
      '*.*.otp',
      'otpHash',
      '*.otpHash',
      'code',
      '*.code',
      'err.config.headers.authorization',
      'err.config.headers.cookie',
      'MONGODB_URI',
      'SMTP_PASS',
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'AI_TRANSLATE_API_KEY',
      'LEGACY_MYSQL_PASSWORD',
      'SEED_ADMIN_PASSWORD',
    ],
    censor: '[redacted]',
  },
});

export default logger;
