import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import bcrypt from 'bcryptjs';
import { generateInviteCode } from '../src/utils/ids.js';

const prefix = process.env.ADMIN_API_PREFIX || '/api/v1/_ops';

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
});

async function seedAdmin(overrides = {}) {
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
    ...overrides,
  });
}

async function loginAdminAgent() {
  await seedAdmin();
  const agent = request.agent(app);
  const res = await agent
    .post(`${prefix}/auth/login`)
    .send({ email: 'admin@test.local', password: 'AdminPass123!' });
  expect(res.status).toBe(200);
  return { agent, login: res.body.data };
}

describe('admin auth crash regression', () => {
  it('returns 401 JSON on bad credentials and health stays 200', async () => {
    await seedAdmin();

    const res = await request(app)
      .post(`${prefix}/auth/login`)
      .send({ email: 'admin@test.local', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBeDefined();

    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
  });
});

describe('admin session restoration', () => {
  it('returns role admin from /auth/me in the same shape as /auth/login', async () => {
    const { login } = await loginAdminAgent();
    expect(login.user.role).toBe('admin');

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.accessToken}`);

    expect(me.status).toBe(200);
    expect(me.body.data.user.role).toBe('admin');
    expect(me.body.data.user).toMatchObject({
      id: login.user.id,
      email: login.user.email,
      username: login.user.username,
    });
  });

  it('restores role admin from the admin refresh cookie', async () => {
    const { agent } = await loginAdminAgent();

    const res = await agent.post(`${prefix}/auth/refresh`).send({});

    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('admin');
    expect(res.body.data.accessToken).toBeTruthy();
  });

  it('restores role admin from the regular refresh endpoint on full reload', async () => {
    const { agent } = await loginAdminAgent();

    const res = await agent.post('/api/v1/auth/refresh').send({});

    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('admin');
    expect(res.body.data.accessToken).toBeTruthy();
  });
});
