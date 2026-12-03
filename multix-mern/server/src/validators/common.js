import { z } from 'zod';

export const emailSchema = z
  .string()
  .trim()
  .min(5, 'Enter a valid email')
  .max(254, 'Email is too long')
  .email('Enter a valid email')
  .transform((value) => value.toLowerCase());

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long');

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be 3-20 characters')
  .max(20, 'Username must be 3-20 characters')
  .regex(/^[A-Za-z0-9_]+$/, 'Use letters, numbers and underscore only');

export const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'Invalid identifier');

export const otpSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');

export const pageQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    search: z.string().trim().max(100).optional().default(''),
  })
  .passthrough();

export const idParamsSchema = z.object({ id: objectIdSchema }).strict();
