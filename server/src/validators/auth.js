import { z } from 'zod';
import { emailSchema, otpSchema, passwordSchema, usernameSchema } from './common.js';

export const emailBodySchema = z.object({ email: emailSchema }).strict();

export const verifyOtpBodySchema = z
  .object({ email: emailSchema, otp: otpSchema })
  .strict();

export const registerBodySchema = z
  .object({
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
    registrationToken: z.string().min(20),
  })
  .strict();

export const loginBodySchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const resetPasswordBodySchema = z
  .object({
    resetToken: z.string().min(20),
    password: passwordSchema,
  })
  .strict();
