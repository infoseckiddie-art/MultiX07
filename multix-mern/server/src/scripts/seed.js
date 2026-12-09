import bcrypt from 'bcryptjs';
import env from '../config/env.js';
import { connectDb, disconnectDb } from '../config/db.js';
import logger from '../config/logger.js';
import { User } from '../models/User.js';
import { Plan } from '../models/Plan.js';
import { AdPromo } from '../models/AdPromo.js';
import { Release } from '../models/Release.js';
import { LandingContent } from '../models/LandingContent.js';
import { allModels } from '../models/index.js';
import { defaultLanding } from '../data/defaultLanding.js';
import { generateInviteCode } from '../utils/ids.js';

const plans = [
  {
    title: 'Basic',
    slug: 'basic',
    subtitle: 'Everything you need to get started',
    amount: 0,
    currency: 'MMK',
    period: 'lifetime',
    features: [
      'Up to 3 accounts per platform',
      'Lifetime free access',
      'Basic session isolation',
      'Community support',
    ],
    maxAccounts: 3,
    isFeatured: false,
    badgeText: '',
    buttonText: 'Free forever',
    buttonVariant: 'success',
    sortOrder: 1,
    active: true,
  },
  {
    title: 'Pro',
    slug: 'pro',
    subtitle: 'For people who run many accounts every day',
    amount: 32000,
    currency: 'MMK',
    period: 'month',
    features: [
      'Unlimited accounts with no restrictions',
      'Premium updates & features',
      'Unlimited instances per app',
      'Session & multi-login',
      'Unlimited workspaces',
      'Priority support',
    ],
    maxAccounts: 0,
    isFeatured: true,
    badgeText: 'POPULAR',
    buttonText: 'Upgrade to Pro',
    buttonVariant: 'primary',
    sortOrder: 2,
    active: true,
  },
];

const releases = [
  {
    version: '1.8.4',
    platform: 'windows',
    installerType: 'msi',
    storageType: 'external',
    status: 'published',
    title: 'Faster translations, smarter notifications',
    summary: 'Telegram Translate upgrade, 13 target languages and faster account switching.',
    notesMarkdown:
      '- Telegram Translate has been upgraded\n- Includes 13 target languages\n- Notification red-dot included\n- Loading system installed to reduce loading time when switching accounts\n- VPN speed is further expanded and improved',
    releasedAt: new Date('2026-08-02T00:00:00.000Z'),
    isLatest: true,
    notifyEnabled: true,
  },
  {
    version: '1.8.3',
    platform: 'windows',
    installerType: 'msi',
    storageType: 'external',
    status: 'published',
    title: 'Stability and session improvements',
    summary: 'Better session isolation and reliability across workspaces.',
    notesMarkdown:
      '- Improved session isolation\n- Reduced memory usage when many workspaces are open\n- Fixed an issue with restoring the last active account',
    releasedAt: new Date('2026-06-18T00:00:00.000Z'),
    isLatest: false,
    notifyEnabled: true,
  },
  {
    version: '1.8.2',
    platform: 'windows',
    installerType: 'msi',
    storageType: 'external',
    status: 'published',
    title: 'Workspace foundations',
    summary: 'Initial workspace management and platform polish.',
    notesMarkdown:
      '- Introduced workspace management\n- Refined platform launcher\n- Performance and stability fixes',
    releasedAt: new Date('2026-04-09T00:00:00.000Z'),
    isLatest: false,
    notifyEnabled: true,
  },
];

const forceAdminUpdate =
  process.argv.includes('--update-admin') || process.env.SEED_FORCE_ADMIN_UPDATE === 'true';

async function seedAdmin() {
  if (env.NODE_ENV === 'production') {
    logger.warn('Refusing to seed the default admin account in production');
    return;
  }
  const passwordHash = await bcrypt.hash(env.SEED_ADMIN_PASSWORD, 12);
  const existing = await User.findOne({
    $or: [{ email: env.SEED_ADMIN_EMAIL }, { username: env.SEED_ADMIN_USERNAME }],
  });

  if (!existing) {
    let user = null;
    for (let i = 0; i < 5; i += 1) {
      try {
        user = await User.create({
          username: env.SEED_ADMIN_USERNAME,
          email: env.SEED_ADMIN_EMAIL,
          passwordHash,
          role: 'admin',
          inviteCode: generateInviteCode(12),
          emailVerified: true,
          emailVerifiedAt: new Date(),
          planSlug: 'pro',
        });
        break;
      } catch (error) {
        if (error?.code === 11000 && error.keyPattern?.inviteCode) continue;
        if (error?.code === 11000) {
          user = await User.findOne({ email: env.SEED_ADMIN_EMAIL });
          break;
        }
        throw error;
      }
    }
    if (!user) throw new Error('Could not seed admin user');
    logger.info({ email: user.email }, 'Admin user created');
    return;
  }

  if (!forceAdminUpdate) {
    logger.info({ email: existing.email }, 'Admin user already exists; skipped (use --update-admin or SEED_FORCE_ADMIN_UPDATE=true to update)');
    return;
  }

  existing.username = env.SEED_ADMIN_USERNAME;
  existing.email = env.SEED_ADMIN_EMAIL;
  existing.passwordHash = passwordHash;
  existing.role = 'admin';
  existing.emailVerified = true;
  existing.emailVerifiedAt = existing.emailVerifiedAt || new Date();
  await existing.save();
  logger.info({ email: existing.email }, 'Admin user updated');
}

async function seedDemoUser() {
  if (env.NODE_ENV === 'production') {
    logger.warn('Refusing to seed the demo account in production');
    return;
  }
  if (!env.SEED_DEMO_USER) return;
  const email = 'demo@multix07.local';
  const passwordHash = await bcrypt.hash('Demo1234!', 12);
  await User.updateOne(
    { email },
    {
      $setOnInsert: {
        username: 'demo_user',
        email,
        passwordHash,
        role: 'user',
        inviteCode: generateInviteCode(12),
        emailVerified: true,
        emailVerifiedAt: new Date(),
        planSlug: 'basic',
      },
    },
    { upsert: true }
  );
  logger.info({ email }, 'Demo user ready (password: Demo1234!)');
}

async function run() {
  const connection = await connectDb();
  logger.info({ db: connection.name }, 'Seeding MongoDB database');

  await Promise.all(allModels.map((model) => model.createIndexes()));
  logger.info('Indexes ensured');

  for (const plan of plans) {
    await Plan.updateOne({ slug: plan.slug }, { $set: plan }, { upsert: true });
  }
  logger.info('Plans seeded');

  await AdPromo.updateOne(
    { title: 'Advertise on MultiX 07' },
    {
      $set: {
        title: 'Advertise on MultiX 07',
        description: 'Reach thousands of daily MultiX users. Contact us to place a promotion.',
        contactLink: `https://t.me/${env.TELEGRAM_USERNAME}`,
        active: true,
      },
    },
    { upsert: true }
  );
  logger.info('Promotion seeded');

  for (const release of releases) {
    await Release.updateOne(
      { version: release.version },
      { $setOnInsert: release },
      { upsert: true }
    );
  }
  logger.info('Releases seeded');

  await LandingContent.updateOne({ key: 'default' }, { $setOnInsert: defaultLanding }, { upsert: true });
  logger.info('Landing content seeded');

  await seedAdmin();
  await seedDemoUser();

  logger.info('Seed complete');
  await disconnectDb();
}

run().catch(async (error) => {
  logger.error({ err: error }, 'Seed failed');
  await disconnectDb().catch(() => {});
  process.exit(1);
});
