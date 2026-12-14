import { z } from 'zod';

const safeUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || v.startsWith('/') || /^https:\/\//i.test(v), 'Invalid link')
  .refine((v) => !/^javascript:/i.test(v) && !/^data:/i.test(v), 'Unsafe link');

const iconKey = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[a-z0-9-]+$/, 'Invalid icon key');
const accentToken = z.enum(['indigo', 'sky', 'emerald', 'violet', 'amber', 'rose']);
const hexColor = z.string().trim().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Invalid color');

const sectionKeys = z.enum([
  'hero',
  'howItWorks',
  'platformsSection',
  'featuresSection',
  'osSection',
  'pricingSection',
  'comingSoonSection',
  'ctaSection',
]);

const collectionKeys = z.enum([
  'platforms',
  'features',
  'os',
  'comingSoon',
  'howItWorksSteps',
  'trustBadges',
  'previewTabs',
]);

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier');

export const sectionOrderSchema = z
  .object({
    sectionOrder: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
    visibility: z.record(sectionKeys, z.boolean()).optional(),
  })
  .strict();

export const sectionUpdateSchemas = {
  hero: z
    .object({
      visible: z.boolean().optional(),
      eyebrow: z.string().trim().max(120).optional(),
      headline: z.string().trim().max(300).optional(),
      headlineAccent: z.string().trim().max(200).optional(),
      subheadline: z.string().trim().max(1000).optional(),
      primaryCtaLabel: z.string().trim().max(80).optional(),
      primaryCtaLink: safeUrl.optional(),
      secondaryCtaLabel: z.string().trim().max(80).optional(),
      secondaryCtaLink: safeUrl.optional(),
    })
    .strict(),
  howItWorks: z
    .object({
      visible: z.boolean().optional(),
      title: z.string().trim().max(200).optional(),
      subtitle: z.string().trim().max(500).optional(),
    })
    .strict(),
  platformsSection: z
    .object({
      visible: z.boolean().optional(),
      eyebrow: z.string().trim().max(120).optional(),
      title: z.string().trim().max(200).optional(),
      subtitle: z.string().trim().max(500).optional(),
    })
    .strict(),
  featuresSection: z
    .object({
      visible: z.boolean().optional(),
      eyebrow: z.string().trim().max(120).optional(),
      title: z.string().trim().max(200).optional(),
      subtitle: z.string().trim().max(500).optional(),
    })
    .strict(),
  osSection: z
    .object({
      visible: z.boolean().optional(),
      eyebrow: z.string().trim().max(120).optional(),
      title: z.string().trim().max(200).optional(),
      subtitle: z.string().trim().max(500).optional(),
    })
    .strict(),
  pricingSection: z
    .object({
      visible: z.boolean().optional(),
      eyebrow: z.string().trim().max(120).optional(),
      title: z.string().trim().max(200).optional(),
      subtitle: z.string().trim().max(500).optional(),
    })
    .strict(),
  comingSoonSection: z
    .object({
      visible: z.boolean().optional(),
      eyebrow: z.string().trim().max(120).optional(),
      title: z.string().trim().max(200).optional(),
      subtitle: z.string().trim().max(500).optional(),
      note: z.string().trim().max(500).optional(),
    })
    .strict(),
  ctaSection: z
    .object({
      visible: z.boolean().optional(),
      eyebrow: z.string().trim().max(120).optional(),
      title: z.string().trim().max(200).optional(),
      subtitle: z.string().trim().max(500).optional(),
      primaryButtonLabel: z.string().trim().max(80).optional(),
      primaryButtonLink: safeUrl.optional(),
      secondaryButtonLabel: z.string().trim().max(80).optional(),
      secondaryButtonLink: safeUrl.optional(),
    })
    .strict(),
};

export const itemSchemas = {
  platforms: z
    .object({
      name: z.string().trim().min(1).max(80),
      category: z.enum(['messaging', 'social', 'email_work', 'other']).default('other'),
      iconKey,
      badge: z.string().trim().max(60).default(''),
      description: z.string().trim().max(500).default(''),
      accentColor: hexColor.default('#26A5E4'),
      visible: z.boolean().default(true),
      sortOrder: z.number().int().min(0).default(0),
    })
    .strict(),
  features: z
    .object({
      title: z.string().trim().min(1).max(120),
      description: z.string().trim().max(500).default(''),
      tag: z.string().trim().max(60).default(''),
      iconKey,
      accent: accentToken.default('indigo'),
      widgetType: z.string().trim().max(60).default('isolation'),
      visible: z.boolean().default(true),
      sortOrder: z.number().int().min(0).default(0),
    })
    .strict(),
  os: z
    .object({
      name: z.string().trim().min(1).max(80),
      statusLabel: z.string().trim().max(80).default(''),
      description: z.string().trim().max(500).default(''),
      iconKey,
      accent: accentToken.default('indigo'),
      visible: z.boolean().default(true),
      sortOrder: z.number().int().min(0).default(0),
    })
    .strict(),
  comingSoon: z
    .object({
      name: z.string().trim().min(1).max(80),
      iconKey,
      category: z.string().trim().max(60).default('Messaging'),
      visible: z.boolean().default(true),
      sortOrder: z.number().int().min(0).default(0),
    })
    .strict(),
  howItWorksSteps: z
    .object({
      stepNumber: z.number().int().min(1).default(1),
      title: z.string().trim().min(1).max(120),
      description: z.string().trim().max(500).default(''),
      iconKey,
      accent: accentToken.default('indigo'),
      visible: z.boolean().default(true),
    })
    .strict(),
  trustBadges: z
    .object({
      label: z.string().trim().min(1).max(120),
      iconKey,
      visible: z.boolean().default(true),
    })
    .strict(),
  previewTabs: z
    .object({
      platformKey: z.string().trim().min(1).max(60),
      accountLabel: z.string().trim().max(120).default(''),
      statusText: z.string().trim().max(60).default('Active'),
      visible: z.boolean().default(true),
    })
    .strict(),
};

export const itemUpdateSchemas = Object.fromEntries(
  Object.entries(itemSchemas).map(([k, s]) => [k, s.partial()])
);

export const collectionKeySchema = collectionKeys;
export const sectionKeySchema = sectionKeys;
export const objectIdSchema = objectId;
export const reorderSchema = z.object({ ids: z.array(objectId).min(1) }).strict();
export const resetSchema = z
  .object({
    sectionKey: z.string().trim().min(1).max(60).optional(),
  })
  .strict();
