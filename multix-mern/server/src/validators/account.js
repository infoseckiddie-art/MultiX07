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
    partitionName: z.string().trim().min(1, 'Partition name is required').max(120),
    platformUrl: urlField,
  })
  .strict();

export const updateAccountBodySchema = z
  .object({
    platform: z.string().trim().max(40).optional(),
    accountName: z.string().trim().min(1).max(120).optional(),
    partitionName: z.string().trim().min(1).max(120).optional(),
    platformUrl: urlField,
  })
  .strict();
