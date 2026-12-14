import { z } from 'zod';

export const redeemBodySchema = z.object({
  code: z
    .string()
    .trim()
    .min(8, 'Invite codes are 8-32 characters')
    .max(32, 'Invite codes are 8-32 characters')
    .regex(/^[A-Za-z0-9]+$/, 'Invite codes contain letters and numbers only')
    .transform((value) => value.toUpperCase()),
});
