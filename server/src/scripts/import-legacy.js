import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import env from '../config/env.js';
import { connectDb, disconnectDb } from '../config/db.js';
import logger from '../config/logger.js';
import { User } from '../models/User.js';
import { Plan } from '../models/Plan.js';
import { InviteCode } from '../models/InviteCode.js';
import { AdPromo } from '../models/AdPromo.js';
import { Feedback } from '../models/Feedback.js';
import { ConnectedAccount } from '../models/ConnectedAccount.js';
import { Release } from '../models/Release.js';
import { generateInviteCode } from '../utils/ids.js';

function parseAmount(value) {
  const match = String(value || '').replace(/,/g, '').match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function connectMysql() {
  return mysql.createConnection({
    host: env.LEGACY_MYSQL_HOST,
    port: env.LEGACY_MYSQL_PORT,
    user: env.LEGACY_MYSQL_USER,
    password: env.LEGACY_MYSQL_PASSWORD,
    database: env.LEGACY_MYSQL_DATABASE,
    dateStrings: true,
  });
}

async function importPlans(db) {
  const [rows] = await db.query('SELECT * FROM pricing_plans');
  for (const row of rows) {
    const slug = slugify(row.title);
    const features = String(row.features || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    await Plan.updateOne(
      { slug },
      {
        $set: {
          title: row.title,
          slug,
          amount: parseAmount(row.amount),
          currency: /ks|mmk/i.test(row.amount) ? 'MMK' : 'USD',
          period: String(row.period || 'month').replace(/^\s*\/\s*/, '').trim(),
          features,
          maxAccounts: /basic/i.test(row.title) ? 3 : 0,
          isFeatured: Boolean(row.is_featured),
          badgeText: row.badge_text || '',
          buttonText: row.button_text || 'Choose plan',
          buttonVariant: /success/i.test(row.button_class)
            ? 'success'
            : /primary/i.test(row.button_class)
              ? 'primary'
              : 'outline',
          sortOrder: row.id,
          active: true,
        },
      },
      { upsert: true }
    );
  }
  logger.info({ count: rows.length }, 'Imported plans');
}

async function importUsers(db) {
  const [rows] = await db.query('SELECT * FROM users');
  const idMap = new Map();
  for (const row of rows) {
    const email = String(row.email || '').toLowerCase().trim();
    if (!email) continue;
    const inviteCode = row.invite_code || generateInviteCode(12);
    const doc = await User.findOneAndUpdate(
      { legacyId: row.id },
      {
        $setOnInsert: {
          legacyId: row.id,
          username: row.username || `user_${row.id}`,
          email,
          passwordHash: row.password,
          inviteCode,
          emailVerified: Boolean(row.is_email_verified),
          emailVerifiedAt: row.email_verified_at ? new Date(row.email_verified_at) : null,
          createdAt: row.created_at ? new Date(row.created_at) : undefined,
          lastLoginAt: row.last_login ? new Date(row.last_login) : null,
          planSlug: slugify(row.subscription_plan || 'Basic') || 'basic',
          subscriptionExpiresAt: row.subscription_expires_at
            ? new Date(row.subscription_expires_at)
            : null,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    idMap.set(String(row.id), doc._id);
  }
  logger.info({ count: rows.length }, 'Imported users');
  return idMap;
}

async function importAdmins(db) {
  const [rows] = await db.query('SELECT * FROM admins');
  for (const row of rows) {
    const email = `${slugify(row.username) || 'admin'}@legacy.multix07.local`;
    let user = await User.findOne({ $or: [{ email }, { username: row.username }] });
    if (!user) {
      user = await User.create({
        username: String(row.username || `admin_${row.id}`).slice(0, 20),
        email,
        passwordHash: row.password,
        role: 'admin',
        inviteCode: generateInviteCode(12),
        emailVerified: true,
        emailVerifiedAt: new Date(),
        planSlug: 'pro',
      });
    } else {
      user.role = 'admin';
      await user.save();
    }
  }
  logger.info({ count: rows.length }, 'Imported admins');
}

async function importInviteCodes(db, userMap) {
  const [rows] = await db.query('SELECT * FROM invite_codes');
  for (const row of rows) {
    let usedBy = null;
    if (row.used_by) {
      const [userRows] = await db.query('SELECT id FROM users WHERE username = ? LIMIT 1', [
        row.used_by,
      ]);
      if (userRows[0]) usedBy = userMap.get(String(userRows[0].id)) || null;
    }
    await InviteCode.updateOne(
      { legacyId: row.id },
      {
        $set: {
          code: String(row.code).toUpperCase(),
          planSlug: slugify(row.plan_name) || 'basic',
          maxDevices: row.max_devices || 1,
          durationDays: row.duration_days || 30,
          isUsed: Boolean(row.is_used),
          usedBy,
          usedAt: row.is_used ? row.created_at && new Date(row.created_at) : null,
          expiresAt: row.expires_at ? new Date(row.expires_at) : null,
          createdAt: row.created_at ? new Date(row.created_at) : undefined,
        },
      },
      { upsert: true }
    );
  }
  logger.info({ count: rows.length }, 'Imported invite codes');
}

async function importAds(db) {
  const [rows] = await db.query('SELECT * FROM ads_promotions');
  for (const row of rows) {
    await AdPromo.updateOne(
      { title: row.title, description: row.description },
      {
        $set: { title: row.title, description: row.description, contactLink: row.contact_link, active: true },
      },
      { upsert: true }
    );
  }
  logger.info({ count: rows.length }, 'Imported ads');
}

async function importFeedback(db) {
  const [rows] = await db.query('SELECT * FROM feedbacks');
  for (const row of rows) {
    await Feedback.updateOne(
      { username: row.username || 'Guest', message: row.message, createdAt: new Date(row.created_at) },
      {
        $setOnInsert: {
          username: row.username || 'Guest',
          email: row.email || '',
          message: row.message,
          status: 'new',
          createdAt: new Date(row.created_at),
        },
      },
      { upsert: true }
    );
  }
  logger.info({ count: rows.length }, 'Imported feedback');
}

async function importAccounts(db, userMap) {
  const [rows] = await db.query('SELECT * FROM accounts');
  let imported = 0;
  for (const row of rows) {
    const userId = userMap.get(String(row.user_id));
    if (!userId) continue;
    await ConnectedAccount.updateOne(
      { legacyId: row.id },
      {
        $set: {
          user: userId,
          accountName: row.account_name,
          partitionName: row.partition_name,
          platformUrl: row.platform_url,
          createdAt: row.created_at ? new Date(row.created_at) : undefined,
        },
      },
      { upsert: true }
    );
    imported += 1;
  }
  logger.info({ imported, skipped: rows.length - imported }, 'Imported connected accounts');
}

async function importCounter() {
  const counterPath = path.resolve(process.cwd(), '../counter.txt');
  if (!fs.existsSync(counterPath)) return;
  const count = Number.parseInt(fs.readFileSync(counterPath, 'utf8').trim(), 10) || 0;
  await Release.updateOne({ isLatest: true }, { $set: { downloadInterestCount: count } });
  logger.info({ count }, 'Imported download counter');
}

async function run() {
  await connectDb();
  const db = await connectMysql();
  try {
    await importPlans(db);
    const userMap = await importUsers(db);
    await importAdmins(db);
    await importInviteCodes(db, userMap);
    await importAds(db);
    await importFeedback(db);
    await importAccounts(db, userMap);
    await importCounter();
    logger.info('Legacy import complete');
  } finally {
    await db.end();
    await disconnectDb();
  }
}

run().catch(async (error) => {
  logger.error({ err: error }, 'Legacy import failed');
  await disconnectDb().catch(() => {});
  process.exit(1);
});
