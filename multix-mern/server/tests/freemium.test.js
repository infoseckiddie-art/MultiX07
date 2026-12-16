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
import { signPurposeToken } from '../src/services/otpService.js';

const prefix = process.env.ADMIN_API_PREFIX || '/api/v1/_ops';
const API = '/api/v1';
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

function createInvite(token, body) {
  return request(app)
    .post(`${prefix}/invite-codes`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
}

function listUsers(token, query = {}) {
  return request(app)
    .get(`${prefix}/users`)
    .query(query)
    .set('Authorization', `Bearer ${token}`);
}

describe('freemium redeem codes', () => {
  it('defaults new redeem codes to the Pro plan', async () => {
    const token = await loginAdmin();

    const res = await createInvite(token, { durationDays: 45 });

    expect(res.status).toBe(201);
    expect(res.body.data.planSlug).toBe('pro');
    expect(res.body.data.durationDays).toBe(45);
  });

  it('rejects creating a Basic redeem code with a clear 400 error', async () => {
    const token = await loginAdmin();

    const res = await createInvite(token, { planSlug: 'basic', durationDays: 30 });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/Basic is free/i);
  });

  it('registers new users on the free Basic plan with their own access key', async () => {
    const email = 'newcomer@test.local';
    const registrationToken = signPurposeToken({ purpose: 'register', email }, '20m');

    const res = await request(app).post(`${API}/auth/register`).send({
      username: 'newcomer',
      email,
      password: 'Password123!',
      registrationToken,
    });

    expect(res.status).toBe(201);
    expect(res.body.data.user.planSlug).toBe('basic');
    expect(res.body.data.user.subscriptionExpiresAt).toBeNull();
    expect(res.body.data.user.inviteCode).toBeTruthy();

    const stored = await User.findOne({ email }).lean();
    expect(stored.planSlug).toBe('basic');
    expect(stored.subscriptionExpiresAt).toBeNull();

    const activation = await request(app).post(`${API}/desktop/activate`).send({
      inviteCode: stored.inviteCode,
      deviceId: 'basic-device',
      deviceName: 'Basic Desktop',
      platform: 'linux',
      appVersion: '2.0.0',
    });

    expect(activation.status).toBe(200);
    expect(activation.body.data.user).toMatchObject({
      planSlug: 'basic',
      subscriptionPlan: 'Free',
      subscriptionExpiresAt: null,
    });
  });

  it('downgrades an expired Pro user but keeps redeemed code history in admin users', async () => {
    const token = await loginAdmin();
    const user = await createUser({
      planSlug: 'pro',
      subscriptionExpiresAt: new Date(Date.now() - 1000),
    });
    const invite = await InviteCode.create({
      code: 'EXPIREDPRO01',
      planSlug: 'pro',
      durationDays: 90,
      isUsed: true,
      usedBy: user._id,
      usedAt: new Date(Date.now() - 120 * DAY_MS),
    });

    const res = await listUsers(token, { search: user.email });

    expect(res.status).toBe(200);
    const item = res.body.data.find((entry) => entry._id === String(user._id));
    expect(item).toBeTruthy();
    expect(item.planSlug).toBe('basic');
    expect(item.subscriptionExpiresAt).toBeNull();
    expect(item.accessKey).toBe(user.inviteCode);
    expect(item.createdAt).toBeTruthy();
    expect(item.latestInviteCode).toMatchObject({
      code: invite.code,
      plan: 'pro',
      durationDays: 90,
    });
    expect(item.inviteCodes.map((entry) => entry.code)).toEqual([invite.code]);
  });

  it('keeps legacy Basic redeem codes readable without crashing', async () => {
    const token = await loginAdmin();
    const user = await createUser();
    const legacy = await InviteCode.create({
      code: 'LEGACYBASIC1',
      planSlug: 'basic',
      durationDays: 30,
      isUsed: true,
      usedBy: user._id,
      usedAt: new Date(Date.now() - 10 * DAY_MS),
    });

    const res = await listUsers(token, { search: user.email });

    expect(res.status).toBe(200);
    const item = res.body.data.find((entry) => entry._id === String(user._id));
    expect(item).toBeTruthy();
    expect(item.latestInviteCode).toMatchObject({
      code: legacy.code,
      plan: 'basic',
      durationDays: 30,
    });
  });
});
