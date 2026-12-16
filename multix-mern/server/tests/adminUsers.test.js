import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Plan } from '../src/models/Plan.js';
import { InviteCode } from '../src/models/InviteCode.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { generateInviteCode } from '../src/utils/ids.js';

const prefix = process.env.ADMIN_API_PREFIX || '/api/v1/_ops';
const DAY_MS = 86400000;

let mongod;
let app;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri());
  app = createApp();
}, 60000);

afterAll(async () => {
  await disconnectDb();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  await Plan.create({ title: 'Basic', slug: 'basic', amount: 0, maxAccounts: 3, active: true });
  await Plan.create({ title: 'Pro', slug: 'pro', amount: 32000, maxAccounts: 0, active: true });
});

async function seedAdmin() {
  const passwordHash = await bcrypt.hash('AdminPass123!', 12);
  return User.create({
    username: 'admin',
    email: 'admin@test.local',
    passwordHash,
    role: 'admin',
    inviteCode: generateInviteCode(12),
    emailVerified: true,
    emailVerifiedAt: new Date(),
    planSlug: 'pro',
    subscriptionExpiresAt: new Date(Date.now() + 30 * DAY_MS),
  });
}

async function loginAdmin() {
  await seedAdmin();
  const res = await request(app)
    .post(`${prefix}/auth/login`)
    .send({ email: 'admin@test.local', password: 'AdminPass123!' });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

async function createUser(overrides = {}) {
  const passwordHash = await bcrypt.hash('UserPass123!', 12);
  return User.create({
    username: `user${Math.random().toString(36).slice(2, 8)}`,
    email: `${Math.random().toString(36).slice(2, 10)}@test.local`,
    passwordHash,
    inviteCode: generateInviteCode(12),
    emailVerified: true,
    emailVerifiedAt: new Date(),
    planSlug: 'basic',
    ...overrides,
  });
}

function patchUser(token, id, body) {
  return request(app)
    .patch(`${prefix}/users/${id}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

function listUsers(token, query = {}) {
  return request(app)
    .get(`${prefix}/users`)
    .query(query)
    .set('Authorization', `Bearer ${token}`);
}

async function createRedeemedCode(user, overrides = {}) {
  return InviteCode.create({
    code: generateInviteCode(12),
    planSlug: 'pro',
    durationDays: 30,
    isUsed: true,
    usedBy: user._id,
    usedAt: new Date(),
    ...overrides,
  });
}

describe('admin user invite codes', () => {
  it('attaches the most recent redeemed code and all codes to each user', async () => {
    const token = await loginAdmin();
    const user = await createUser();
    const older = await createRedeemedCode(user, {
      code: 'OLDERCODE123',
      durationDays: 30,
      usedAt: new Date(Date.now() - 60 * DAY_MS),
    });
    const newer = await createRedeemedCode(user, {
      code: 'NEWERCODE123',
      durationDays: 90,
      usedAt: new Date(Date.now() - DAY_MS),
    });

    const res = await listUsers(token, { search: user.email });
    expect(res.status).toBe(200);
    const item = res.body.data.find((entry) => entry._id === String(user._id));
    expect(item).toBeTruthy();
    expect(item.accessKey).toBe(user.inviteCode);
    expect(item.accessKeyHashOnly).toBe(false);
    expect(item.accessKeyHint).toBe(user.inviteCode.slice(-4));
    expect(item.createdAt).toBeTruthy();
    expect(item.latestInviteCode).toMatchObject({
      code: newer.code,
      plan: 'pro',
      durationDays: 90,
    });
    expect(item.inviteCodes.map((code) => code.code)).toEqual([newer.code, older.code]);
    expect(item.inviteCodes[0]).toMatchObject({
      code: newer.code,
      plan: 'pro',
      durationDays: 90,
    });
    expect(item.inviteCodes[0].redeemedAt).toBeTruthy();
  });

  it('returns the access key and empty redeem history when no code was redeemed', async () => {
    const token = await loginAdmin();
    const user = await createUser();

    const res = await listUsers(token, { search: user.email });
    expect(res.status).toBe(200);
    const item = res.body.data.find((entry) => entry._id === String(user._id));
    expect(item).toBeTruthy();
    expect(item.accessKey).toBe(user.inviteCode);
    expect(item.latestInviteCode).toBeNull();
    expect(item.inviteCodes).toEqual([]);
  });

  it('finds a user by a redeemed invite code', async () => {
    const token = await loginAdmin();
    const user = await createUser();
    const code = await createRedeemedCode(user, { code: 'SEARCHME9999' });

    const res = await listUsers(token, { search: code.code.toLowerCase() });
    expect(res.status).toBe(200);
    expect(res.body.data.map((entry) => entry._id)).toContain(String(user._id));
  });

  it('finds a user by their access key', async () => {
    const token = await loginAdmin();
    const user = await createUser({ inviteCode: 'ACCESSKEY999' });

    const res = await listUsers(token, { search: user.inviteCode.toLowerCase() });
    expect(res.status).toBe(200);
    expect(res.body.data.map((entry) => entry._id)).toContain(String(user._id));
  });
});

describe('admin user plan expiry handling', () => {
  it('defaults a Pro upgrade without a duration to a finite 30 day expiry', async () => {
    const token = await loginAdmin();
    const user = await createUser();

    const res = await patchUser(token, user._id, { planSlug: 'pro' });
    expect(res.status).toBe(200);
    expect(res.body.data.planSlug).toBe('pro');
    expect(res.body.data.subscriptionExpiresAt).toBeTruthy();

    const expiry = new Date(res.body.data.subscriptionExpiresAt).getTime();
    const expected = Date.now() + 30 * DAY_MS;
    expect(Math.abs(expiry - expected)).toBeLessThan(5000);
  });

  it('extends an active Pro subscription by durationDays from the current expiry', async () => {
    const token = await loginAdmin();
    const oldExpiry = new Date(Date.now() + 10 * DAY_MS);
    const user = await createUser({
      planSlug: 'pro',
      subscriptionExpiresAt: oldExpiry,
    });

    const res = await patchUser(token, user._id, { planSlug: 'pro', durationDays: 30 });
    expect(res.status).toBe(200);

    const expiry = new Date(res.body.data.subscriptionExpiresAt).getTime();
    expect(Math.abs(expiry - (oldExpiry.getTime() + 30 * DAY_MS))).toBeLessThan(5000);
  });

  it('supports an explicit lifetime subscription', async () => {
    const token = await loginAdmin();
    const user = await createUser({ planSlug: 'pro', subscriptionExpiresAt: new Date() });

    const res = await patchUser(token, user._id, { planSlug: 'pro', lifetime: true });
    expect(res.status).toBe(200);
    expect(res.body.data.planSlug).toBe('pro');
    expect(res.body.data.subscriptionExpiresAt).toBeNull();
  });

  it('clears the expiry when downgrading a user to Basic', async () => {
    const token = await loginAdmin();
    const user = await createUser({
      planSlug: 'pro',
      subscriptionExpiresAt: new Date(Date.now() + 30 * DAY_MS),
    });

    const res = await patchUser(token, user._id, { planSlug: 'basic' });
    expect(res.status).toBe(200);
    expect(res.body.data.planSlug).toBe('basic');
    expect(res.body.data.subscriptionExpiresAt).toBeNull();
  });

  it('records the resolved plan and expiry in the audit log', async () => {
    const token = await loginAdmin();
    const user = await createUser();

    await patchUser(token, user._id, { planSlug: 'pro', durationDays: 90 });

    const log = await AuditLog.findOne({ action: 'admin.user_update' }).lean();
    expect(log).toBeTruthy();
    expect(log.metadata.previousPlanSlug).toBe('basic');
    expect(log.metadata.planSlug).toBe('pro');
    expect(log.metadata.subscriptionExpiresAt).toBeTruthy();
  });

  it('auto-downgrades an expired Pro subscription to Basic on web access', async () => {
    const user = await createUser({
      planSlug: 'pro',
      subscriptionExpiresAt: new Date(Date.now() - 1000),
    });

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'UserPass123!' });
    expect(login.status).toBe(200);

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.planSlug).toBe('basic');
    expect(me.body.data.user.subscriptionExpiresAt).toBeNull();

    const stored = await User.findById(user._id).lean();
    expect(stored.planSlug).toBe('basic');
    expect(stored.subscriptionExpiresAt).toBeNull();
  });
});
