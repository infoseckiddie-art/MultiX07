import { z } from 'zod';
import { emailSchema, passwordSchema, usernameSchema } from './common.js';

export const updateProfileBodySchema = z
  .object({
    username: usernameSchema.optional(),
  })
  .strict();

export const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .strict();

export const changeEmailRequestBodySchema = z
  .object({
    email: emailSchema,
    currentPassword: z.string().min(1).max(128),
  })
  .strict();

export const changeEmailVerifyBodySchema = z
  .object({
    email: emailSchema,
    otp: z.string().regex(/^\d{6}$/),
  })
  .strict();
