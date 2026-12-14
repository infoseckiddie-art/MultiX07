import mongoose from 'mongoose';

const trustBadgeSchema = new mongoose.Schema(
  {
    label: { type: String, default: '', trim: true, maxlength: 120 },
    iconKey: { type: String, default: 'sparkles', trim: true, maxlength: 60 },
    visible: { type: Boolean, default: true },
  },
  { _id: true }
);

const previewTabSchema = new mongoose.Schema(
  {
    platformKey: { type: String, default: 'telegram', trim: true, maxlength: 60 },
    accountLabel: { type: String, default: '', trim: true, maxlength: 120 },
    statusText: { type: String, default: 'Active', trim: true, maxlength: 60 },
    visible: { type: Boolean, default: true },
  },
  { _id: true }
);

const heroSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    eyebrow: { type: String, default: '', trim: true, maxlength: 120 },
    headline: { type: String, default: '', trim: true, maxlength: 300 },
    headlineAccent: { type: String, default: '', trim: true, maxlength: 200 },
    subheadline: { type: String, default: '', trim: true, maxlength: 1000 },
    primaryCtaLabel: { type: String, default: '', trim: true, maxlength: 80 },
    primaryCtaLink: { type: String, default: '/', trim: true, maxlength: 500 },
    secondaryCtaLabel: { type: String, default: '', trim: true, maxlength: 80 },
    secondaryCtaLink: { type: String, default: '/', trim: true, maxlength: 500 },
    trustBadges: { type: [trustBadgeSchema], default: [] },
    previewTabs: { type: [previewTabSchema], default: [] },
  },
  { _id: false }
);

const howItWorksStepSchema = new mongoose.Schema(
  {
    stepNumber: { type: Number, default: 1, min: 1 },
    title: { type: String, default: '', trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    iconKey: { type: String, default: 'rocket', trim: true, maxlength: 60 },
    accent: {
      type: String,
      enum: ['indigo', 'sky', 'emerald', 'violet', 'amber', 'rose'],
      default: 'indigo',
    },
    visible: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: true }
);

const howItWorksSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 500 },
    steps: { type: [howItWorksStepSchema], default: [] },
  },
  { _id: false }
);

const platformItemSchema = new mongoose.Schema(
  {
    name: { type: String, default: '', trim: true, maxlength: 80 },
    category: {
      type: String,
      enum: ['messaging', 'social', 'email_work', 'other'],
      default: 'other',
    },
    iconKey: { type: String, default: 'telegram', trim: true, maxlength: 60 },
    badge: { type: String, default: '', trim: true, maxlength: 60 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    accentColor: { type: String, default: '#26A5E4', trim: true, maxlength: 16 },
    visible: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: true }
);

const platformsSectionSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    eyebrow: { type: String, default: '', trim: true, maxlength: 120 },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 500 },
    items: { type: [platformItemSchema], default: [] },
  },
  { _id: false }
);

const featureItemSchema = new mongoose.Schema(
  {
    title: { type: String, default: '', trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    tag: { type: String, default: '', trim: true, maxlength: 60 },
    iconKey: { type: String, default: 'layers', trim: true, maxlength: 60 },
    accent: {
      type: String,
      enum: ['indigo', 'sky', 'emerald', 'violet', 'amber', 'rose'],
      default: 'indigo',
    },
    widgetType: { type: String, default: 'isolation', trim: true, maxlength: 60 },
    visible: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: true }
);

const featuresSectionSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    eyebrow: { type: String, default: '', trim: true, maxlength: 120 },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 500 },
    items: { type: [featureItemSchema], default: [] },
  },
  { _id: false }
);

const osItemSchema = new mongoose.Schema(
  {
    name: { type: String, default: '', trim: true, maxlength: 80 },
    statusLabel: { type: String, default: '', trim: true, maxlength: 80 },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    iconKey: { type: String, default: 'monitor', trim: true, maxlength: 60 },
    accent: {
      type: String,
      enum: ['indigo', 'sky', 'emerald', 'violet', 'amber', 'rose'],
      default: 'indigo',
    },
    visible: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: true }
);

const osSectionSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    eyebrow: { type: String, default: '', trim: true, maxlength: 120 },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 500 },
    items: { type: [osItemSchema], default: [] },
  },
  { _id: false }
);

const pricingSectionSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    eyebrow: { type: String, default: '', trim: true, maxlength: 120 },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
);

const comingSoonItemSchema = new mongoose.Schema(
  {
    name: { type: String, default: '', trim: true, maxlength: 80 },
    iconKey: { type: String, default: 'slack', trim: true, maxlength: 60 },
    category: { type: String, default: 'Messaging', trim: true, maxlength: 60 },
    visible: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: true }
);

const comingSoonSectionSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    eyebrow: { type: String, default: '', trim: true, maxlength: 120 },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 500 },
    note: { type: String, default: '', trim: true, maxlength: 500 },
    items: { type: [comingSoonItemSchema], default: [] },
  },
  { _id: false }
);

const ctaSectionSchema = new mongoose.Schema(
  {
    visible: { type: Boolean, default: true },
    eyebrow: { type: String, default: '', trim: true, maxlength: 120 },
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 500 },
    primaryButtonLabel: { type: String, default: '', trim: true, maxlength: 80 },
    primaryButtonLink: { type: String, default: '/', trim: true, maxlength: 500 },
    secondaryButtonLabel: { type: String, default: '', trim: true, maxlength: 80 },
    secondaryButtonLink: { type: String, default: '/', trim: true, maxlength: 500 },
  },
  { _id: false }
);

const landingContentSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'default', index: true },
    sectionOrder: {
      type: [String],
      default: ['hero', 'platforms', 'features', 'os', 'pricing', 'comingSoon', 'cta'],
    },
    hero: { type: heroSchema, default: () => ({}) },
    howItWorks: { type: howItWorksSchema, default: () => ({}) },
    platformsSection: { type: platformsSectionSchema, default: () => ({}) },
    featuresSection: { type: featuresSectionSchema, default: () => ({}) },
    osSection: { type: osSectionSchema, default: () => ({}) },
    pricingSection: { type: pricingSectionSchema, default: () => ({}) },
    comingSoonSection: { type: comingSoonSectionSchema, default: () => ({}) },
    ctaSection: { type: ctaSectionSchema, default: () => ({}) },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

export const LandingContent = mongoose.model('LandingContent', landingContentSchema);
export default LandingContent;
