import { z } from 'zod';
import { emailSchema, objectIdSchema, pageQuerySchema } from './common.js';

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

export const adminFeedbackQuerySchema = pageQuerySchema.extend({
  status: z.enum(['new', 'read']).optional(),
});

export const adminUserUpdateSchema = z
  .object({
    planSlug: z.string().trim().max(50).optional(),
    subscriptionExpiresAt: z.union([z.string().datetime(), z.null()]).optional(),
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
    maxDevices: z.coerce.number().int().min(0).optional().default(1),
    isFeatured: z.boolean().optional().default(false),
    badgeText: z.string().trim().max(50).optional().default(''),
    buttonText: z.string().trim().max(50).optional().default('Choose plan'),
    buttonVariant: z.enum(['primary', 'outline', 'success']).optional().default('outline'),
    sortOrder: z.coerce.number().int().optional().default(0),
    active: z.boolean().optional().default(true),
  })
  .strict();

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
    planSlug: z.string().trim().min(1).max(50),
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

export const releaseBodySchema = z
  .object({
    version: z.string().trim().min(1).max(30),
    title: z.string().trim().max(200).optional().default(''),
    summary: z.string().trim().max(500).optional().default(''),
    notesMarkdown: z.string().max(20000).optional().default(''),
    releasedAt: z.string().datetime().optional(),
    isLatest: z.boolean().optional().default(false),
    downloadAvailable: z.boolean().optional().default(false),
    downloadUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .default('')
      .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'Enter a valid URL'),
    notifyEnabled: z.boolean().optional().default(true),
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
