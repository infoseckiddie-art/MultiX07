import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

const bool = (fallback) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined ? fallback : value === 'true'));

const trustProxy = z
  .string()
  .optional()
  .default('false')
  .transform((value) => {
    const trimmed = value.trim();
    if (trimmed === '' || trimmed === 'false') return false;
    if (trimmed === 'true') return true;
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    return trimmed;
  });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  PORT: z.coerce.number().int().positive().default(5000),
  TRUST_PROXY: trustProxy,
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/multix'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  JWT_ACCESS_SECRET: z
    .string()
    .default(isProd ? '' : 'dev-access-secret-change-me-please-1234567890'),
  JWT_REFRESH_SECRET: z
    .string()
    .default(isProd ? '' : 'dev-refresh-secret-change-me-please-1234567890'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL: z.string().default('7d'),
  DESKTOP_TOKEN_TTL: z.string().default('30d'),
  DESKTOP_MAX_DEVICES: z.coerce.number().int().positive().default(1),
  COOKIE_SECURE: bool(isProd),
  COOKIE_DOMAIN: z.string().default(''),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  ADMIN_API_PREFIX: z.string().default('/api/v1/_ops'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().default('MultiX 07 <no-reply@multix07.com>'),
  OTP_TTL_MINUTES: z.coerce.number().int().positive().default(10),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  TELEGRAM_USERNAME: z.string().default('multix07support'),
  SEED_ADMIN_USERNAME: z.string().default('admin'),
  SEED_ADMIN_EMAIL: z.string().default('admin@multix07.local'),
  SEED_ADMIN_PASSWORD: z.string().default('ChangeMe123!'),
  SEED_DEMO_USER: bool(false),
  LEGACY_MYSQL_HOST: z.string().default('127.0.0.1'),
  LEGACY_MYSQL_PORT: z.coerce.number().int().positive().default(3306),
  LEGACY_MYSQL_USER: z.string().default('root'),
  LEGACY_MYSQL_PASSWORD: z.string().default(''),
  LEGACY_MYSQL_DATABASE: z.string().default('multix_db'),
  RELEASE_STORAGE_DIR: z.string().default('./storage/releases'),
  RELEASE_MAX_FILE_MB: z.coerce.number().int().positive().default(500),
  TRANSLATE_PROVIDER: z.enum(['google', 'ai']).default('google'),
  AI_TRANSLATE_BASE_URL: z
    .string()
    .default('https://generativelanguage.googleapis.com/v1beta/openai'),
  AI_TRANSLATE_MODEL: z.string().default('gemini-3.5-flash-lite'),
  AI_TRANSLATE_API_KEY: z.string().default(''),
  AI_TRANSLATE_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
  TRANSLATE_FALLBACK_GOOGLE: bool(true),
  TRANSLATE_REQUIRE_PRO: bool(false),
  TRANSLATE_DAILY_LIMIT_FREE: z.coerce.number().int().positive().default(300),
  TRANSLATE_DAILY_LIMIT_PRO: z.coerce.number().int().positive().default(3000),
  TRANSLATE_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(45),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsed.data;

export const allowedOrigins = env.CLIENT_ORIGIN.split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

if (!env.ADMIN_API_PREFIX.startsWith('/api/')) {
  console.error('ADMIN_API_PREFIX must start with /api/');
  process.exit(1);
}

if (env.COOKIE_SAME_SITE === 'none' && !env.COOKIE_SECURE) {
  console.error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true.');
  process.exit(1);
}

const insecureSecret = (secret) => secret.includes('replace-with') || secret.includes('change-me');

if (
  isProd &&
  (!env.JWT_ACCESS_SECRET ||
    !env.JWT_REFRESH_SECRET ||
    env.JWT_ACCESS_SECRET.length < 32 ||
    env.JWT_REFRESH_SECRET.length < 32 ||
    insecureSecret(env.JWT_ACCESS_SECRET) ||
    insecureSecret(env.JWT_REFRESH_SECRET))
) {
  console.error(
    'JWT secrets must be at least 32 characters and must not use placeholder values in production.'
  );
  process.exit(1);
}

if (isProd && !env.MONGODB_URI) {
  console.error('MONGODB_URI is required in production.');
  process.exit(1);
}

if (isProd && !env.SMTP_HOST) {
  console.warn('SMTP_HOST is not set. OTP emails will not be delivered in production.');
}

if (isProd && env.ADMIN_API_PREFIX === '/api/v1/_ops') {
  console.warn(
    'ADMIN_API_PREFIX is using the default value. Change it to an unguessable path in production.'
  );
}

if (env.TRANSLATE_PROVIDER === 'ai' && !env.AI_TRANSLATE_API_KEY) {
  console.warn(
    'TRANSLATE_PROVIDER=ai but AI_TRANSLATE_API_KEY is empty. Falling back to Google Translate.'
  );
}

export const isProduction = isProd;
export { isTest };
export default env;
