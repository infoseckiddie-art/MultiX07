import { z } from 'zod';

const urlField = z
  .string()
  .trim()
  .max(500)
  .optional()
  .default('')
  .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'Enter a valid URL');

export const createAccountBodySchema = z
  .object({
    platform: z.string().trim().max(40).optional().default(''),
    accountName: z.string().trim().min(1, 'Account name is required').max(120),
    // Accepted for backwards compatibility only. The controller always
    // generates the partition server-side and ignores this value.
    partitionName: z.string().trim().max(120).optional(),
    platformUrl: urlField,
  })
  .strict();
