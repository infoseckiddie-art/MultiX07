import { z } from 'zod';
import { emailSchema, objectIdSchema, pageQuerySchema } from './common.js';
import { badRequest } from '../utils/AppError.js';

export const feedbackBodySchema = z
  .object({
    username: z.string().trim().max(100).optional().default('Guest'),
    email: z.union([z.literal(''), emailSchema]).optional().default(''),
    message: z.string().trim().min(5, 'Tell us a little more').max(2000),
  })
  .strict();

export const releaseIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const notifyBodySchema = z.object({ email: emailSchema }).strict();

export const listQuerySchema = pageQuerySchema;

export const adminUserQuerySchema = pageQuerySchema.extend({
  plan: z.string().trim().max(50).optional().default(''),
});

const feedbackStatusFilter = z.preprocess((value) => {
  if (value === undefined || value === null) return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === '' || normalized === 'all') return undefined;
  return normalized;
}, z.enum(['new', 'read']).optional());

export const adminFeedbackQuerySchema = pageQuerySchema.extend({
  status: feedbackStatusFilter,
});

export const adminUserUpdateSchema = z
  .object({
    planSlug: z.string().trim().max(50).optional(),
    subscriptionExpiresAt: z.union([z.string().datetime(), z.null()]).optional(),
    expiresAt: z.union([z.string().datetime(), z.null()]).optional(),
    durationDays: z.coerce.number().int().min(1).max(3650).optional(),
    lifetime: z.boolean().optional(),
    role: z.enum(['user', 'admin']).optional(),
    emailVerified: z.boolean().optional(),
    locked: z.boolean().optional(),
  })
  .strict();

export const planBodySchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and dashes')
      .transform((value) => value.toLowerCase()),
    subtitle: z.string().trim().max(200).optional().default(''),
    amount: z.coerce.number().min(0),
    currency: z.string().trim().max(10).optional().default('MMK'),
    period: z.string().trim().max(50).optional().default('month'),
    features: z.array(z.string().trim().min(1).max(200)).max(30).optional().default([]),
    maxAccounts: z.coerce.number().int().min(0).optional().default(3),
    isFeatured: z.boolean().optional().default(false),
    badgeText: z.string().trim().max(50).optional().default(''),
    buttonText: z.string().trim().max(50).optional().default('Choose plan'),
    buttonVariant: z.enum(['primary', 'outline', 'success']).optional().default('outline'),
    sortOrder: z.coerce.number().int().optional().default(0),
    active: z.boolean().optional().default(true),
  })
  .strict();

const proRedeemPlanSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .optional()
  .default('pro')
  .transform((value) => value.toLowerCase())
  .refine((value) => {
    if (value === 'basic' || value === 'free') {
      throw badRequest('Basic is free by default. Redeem codes can only upgrade users to Pro.');
    }
    if (value !== 'pro') {
      throw badRequest('Redeem codes can only grant the Pro plan.');
    }
    return true;
  });

export const inviteCodeBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(8)
      .max(32)
      .regex(/^[A-Za-z0-9]+$/)
      .transform((value) => value.toUpperCase())
      .optional(),
    planSlug: proRedeemPlanSlugSchema,
    maxDevices: z.coerce.number().int().min(1).optional().default(1),
    durationDays: z.coerce.number().int().min(1).max(3650).optional().default(30),
    expiresAt: z.union([z.string().datetime(), z.null()]).optional(),
  })
  .strict();

export const adBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(1000),
    contactLink: z
      .string()
      .trim()
      .max(500)
      .optional()
      .default('')
      .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'Enter a valid URL'),
    active: z.boolean().optional().default(true),
  })
  .strict();

const boolField = z.preprocess((value) => {
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return value;
}, z.boolean());

const semverField = z.string().trim().refine((value) => /^[vV]?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value), 'Invalid SemVer version');

function isBlockedExternalHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '::1' || host === '0.0.0.0') return true;
  if (host.endsWith('.local')) return true;
  if (host.startsWith('127.') || host.startsWith('169.254.')) return true;
  if (host.startsWith('10.') || host.startsWith('192.168.')) return true;
  return /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

const externalUrlField = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    if (value === '') return true;
    try {
      const url = new URL(value);
      const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
      if (url.protocol === 'http:') {
        const localAllowed =
          (host === 'localhost' || host === '127.0.0.1') && process.env.NODE_ENV !== 'production';
        if (!localAllowed) return false;
      } else if (url.protocol !== 'https:') {
        return false;
      }
      if (process.env.NODE_ENV === 'production' && isBlockedExternalHost(url.hostname)) return false;
      return true;
    } catch {
      return false;
    }
  }, 'External URL must be a direct https:// URL');

const releaseNotesField = z
  .preprocess((value) => {
    if (value === undefined || value === null || value === '') return [];
    if (Array.isArray(value)) return value;
    const text = String(value).trim();
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        return Array.isArray(parsed) ? parsed : [text];
      } catch {
        return [text];
      }
    }
    return text.split(/\r?\n/);
  }, z.array(z.string().trim().max(2000)).max(100))
  .optional()
  .default([]);

export const releaseBodySchema = z
  .object({
    version: semverField,
    platform: z.enum(['windows', 'macos', 'linux']).optional().default('windows'),
    architecture: z.string().trim().max(50).optional().default('x64'),
    os: z.string().trim().max(100).optional(),
    installerType: z.enum(['msi', 'exe', 'deb', 'appimage', 'dmg', 'zip', 'pkg', 'rpm', 'targz']).optional(),
    storageType: z.enum(['local', 'external']).optional(),
    externalUrl: externalUrlField.optional().default(''),
    fileName: z.string().trim().max(200).optional().default(''),
    downloadFileName: z.string().trim().max(200).optional().default(''),
    fileSize: z.coerce.number().int().min(0).optional().default(0),
    sha256: z.string().trim().toLowerCase().refine((v) => v === '' || /^[a-f0-9]{64}$/.test(v), 'Invalid SHA-256').optional().default(''),
    changelog: z.string().max(50000).optional().default(''),
    title: z.string().trim().max(200).optional().default(''),
    summary: z.string().trim().max(500).optional().default(''),
    notesMarkdown: z.string().max(20000).optional().default(''),
    releaseNotes: releaseNotesField,
    downloadUrl: z.string().trim().max(2000).optional().default(''),
    releasedAt: z.string().datetime().optional(),
    status: z.enum(['draft', 'published', 'archived']).optional(),
    isLatest: boolField.optional().default(false),
    isActive: boolField.optional(),
    isMandatory: boolField.optional().default(false),
    minSupportedVersion: z.string().trim().refine((v) => v === '' || /^[vV]?\d+\.\d+\.\d+/.test(v), 'Invalid SemVer').optional().default(''),
    publishNow: boolField.optional().default(false),
    setAsLatest: boolField.optional().default(false),
  })
  .strict();

export const feedbackStatusSchema = z.object({ status: z.enum(['new', 'read']) }).strict();

export const planUpdateSchema = planBodySchema.partial();
export const releaseUpdateSchema = releaseBodySchema.partial();
export const inviteCodeUpdateSchema = z
  .object({
    planSlug: z.string().trim().min(1).max(50).optional(),
    maxDevices: z.coerce.number().int().min(1).optional(),
    durationDays: z.coerce.number().int().min(1).max(3650).optional(),
    expiresAt: z.union([z.string().datetime(), z.null()]).optional(),
    isUsed: z.boolean().optional(),
  })
  .strict();
