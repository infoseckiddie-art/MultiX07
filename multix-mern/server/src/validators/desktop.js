import { z } from 'zod';

export const activateBodySchema = z
  .object({
    inviteCode: z
      .string()
      .trim()
      .min(1, 'Invitation code is required')
      .max(64, 'Invitation code is too long')
      .transform((value) => value.toUpperCase()),
    deviceId: z.string().trim().min(1, 'Device id is required').max(300),
    deviceName: z.string().trim().max(120).optional().default(''),
    platform: z.string().trim().max(40).optional().default(''),
    appVersion: z.string().trim().max(40).optional().default(''),
  })
  .strict();

const urlField = z
  .string()
  .trim()
  .max(500)
  .optional()
  .default('')
  .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'Enter a valid URL');

function normalizeAccountKeys(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const normalized = { ...value };
  if (normalized.accountName === undefined && normalized.account_name !== undefined) {
    normalized.accountName = normalized.account_name;
  }
  if (normalized.partitionName === undefined && normalized.partition_name !== undefined) {
    normalized.partitionName = normalized.partition_name;
  }
  if (normalized.platformUrl === undefined && normalized.platform_url !== undefined) {
    normalized.platformUrl = normalized.platform_url;
  }
  delete normalized.account_name;
  delete normalized.partition_name;
  delete normalized.platform_url;
  return normalized;
}

export const createDesktopAccountBodySchema = z.preprocess(
  normalizeAccountKeys,
  z
    .object({
      platform: z.string().trim().max(40).optional().default(''),
      accountName: z.string().trim().min(1, 'Account name is required').max(120),
      // Accepted for backwards compatibility only. The controller generates
      // the partition server-side from the authenticated user.
      partitionName: z.string().trim().max(120).optional(),
      platformUrl: urlField,
    })
    .strict()
);

export const deleteDesktopAccountBodySchema = z
  .object({
    id: z.string().trim().min(1).max(300).optional(),
    partitionName: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.id || value.partitionName), {
    message: 'Provide an account id or partitionName',
  });

export const desktopAccountIdParamsSchema = z
  .object({ id: z.string().trim().min(1).max(300) })
  .strict();

const translateContextSchema = z
  .object({
    role: z.enum(['me', 'them']),
    text: z.string().trim().min(1, 'Context text is required').max(240, 'Context text is too long'),
  })
  .strict();

export const translateBodySchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, 'Text is required')
      .max(4000, 'Text must be 4000 characters or fewer'),
    targetLang: z.string().trim().min(2, 'Target language is required').max(10),
    sourceLang: z.string().trim().min(2).max(10).optional().default('auto'),
    tone: z.enum(['auto', 'business', 'casual']).optional().default('auto'),
    context: z
      .array(translateContextSchema)
      .max(4, 'Context can include at most 4 messages')
      .optional()
      .default([]),
  })
  .strict();
