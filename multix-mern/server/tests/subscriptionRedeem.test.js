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
import { generateInviteCode } from '../src/utils/ids.js';

const DAY_MS = 86400000;
const API = '/api/v1';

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

async function login(user) {
  const res = await request(app)
    .post(`${API}/auth/login`)
    .send({ email: user.email, password: 'UserPass123!' });
  expect(res.status).toBe(200);
  return res.body.data.accessToken;
}

async function createCode(durationDays, overrides = {}) {
  return InviteCode.create({
    code: generateInviteCode(12),
    planSlug: 'pro',
    maxDevices: 1,
    durationDays,
    ...overrides,
  });
}

function redeem(token, body) {
  return request(app)
    .post(`${API}/subscription/redeem`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

describe('invitation code redemption duration', () => {
  it('uses the code duration and ignores client-supplied duration fields', async () => {
    const user = await createUser();
    const token = await login(user);
    const invite = await createCode(90);

    const res = await redeem(token, {
      code: invite.code,
      durationMonths: 12,
      durationDays: 999,
    });

    expect(res.status).toBe(200);
    expect(res.body.data.plan.slug).toBe('pro');
    const expiry = new Date(res.body.data.subscriptionExpiresAt).getTime();
    expect(res.body.data.expiresAt).toBe(res.body.data.subscriptionExpiresAt);
    expect(Math.abs(expiry - (Date.now() + 90 * DAY_MS))).toBeLessThan(10_000);

    const stored = await User.findById(user._id).lean();
    expect(stored.planSlug).toBe('pro');
    expect(Math.abs(stored.subscriptionExpiresAt.getTime() - expiry)).toBeLessThan(1000);
  });

  it('extends an existing active subscription from its current expiry', async () => {
    const activeExpiry = new Date(Date.now() + 10 * DAY_MS);
    const user = await createUser({ planSlug: 'pro', subscriptionExpiresAt: activeExpiry });
    const token = await login(user);
    const invite = await createCode(30);

    const res = await redeem(token, { code: invite.code });

    expect(res.status).toBe(200);
    const expiry = new Date(res.body.data.subscriptionExpiresAt).getTime();
    expect(Math.abs(expiry - (activeExpiry.getTime() + 30 * DAY_MS))).toBeLessThan(10_000);
  });
});
