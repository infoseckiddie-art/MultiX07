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

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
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
  COOKIE_SECURE: bool(isProd),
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
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = parsed.data;

if (!env.ADMIN_API_PREFIX.startsWith('/api/')) {
  console.error('ADMIN_API_PREFIX must start with /api/');
  process.exit(1);
}

if (isProd && (!env.JWT_ACCESS_SECRET || !env.JWT_REFRESH_SECRET)) {
  console.error('JWT secrets are required in production.');
  process.exit(1);
}

if (isProd && !env.MONGODB_URI) {
  console.error('MONGODB_URI is required in production.');
  process.exit(1);
}

if (isProd && !env.SMTP_HOST) {
  console.warn('SMTP_HOST is not set. OTP emails will not be delivered in production.');
}

export const isProduction = isProd;
export { isTest };
export default env;
