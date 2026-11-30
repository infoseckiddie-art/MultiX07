import { z } from 'zod';

export const redeemBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(8, 'Invite codes are 8-32 characters')
      .max(32, 'Invite codes are 8-32 characters')
      .regex(/^[A-Za-z0-9]+$/, 'Invite codes contain letters and numbers only')
      .transform((value) => value.toUpperCase()),
    durationMonths: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  })
  .strict();
