import pino from 'pino';
import env from './env.js';

const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      'password',
      '*.password',
      '*.otp',
      '*.otpHash',
      '*.refreshToken',
    ],
    censor: '[redacted]',
  },
});

export default logger;
