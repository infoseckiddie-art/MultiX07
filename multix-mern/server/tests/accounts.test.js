import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Plan } from '../src/models/Plan.js';
import { AuthSession } from '../src/models/AuthSession.js';
import { ConnectedAccount } from '../src/models/ConnectedAccount.js';
import { randomToken } from '../src/utils/ids.js';
import { signAccessToken } from '../src/utils/tokens.js';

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
  await Plan.create({
    title: 'Basic',
    slug: 'basic',
    amount: 0,
    maxAccounts: 3,
    active: true,
  });
});

async function authFixture() {
  const passwordHash = await bcrypt.hash('UserPass123!', 12);
  const user = await User.create({
    username: `web${Math.random().toString(36).slice(2, 8)}`,
    email: `${Math.random().toString(36).slice(2, 10)}@test.local`,
    passwordHash,
    inviteCode: `WEB${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    planSlug: 'basic',
  });
  const session = await AuthSession.create({
    user: user._id,
    jti: randomToken(24),
    refreshTokenHash: 'test',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  const token = signAccessToken(user, session);
  return { user, auth: { Authorization: `Bearer ${token}` } };
}

describe('web connected accounts hardening', () => {
  it('ignores client partitions and never exposes raw partition strings', async () => {
    const { user, auth } = await authFixture();
    const malicious = 'persist:user_attacker_controlled';

    const created = await request(app).post('/api/v1/accounts').set(auth).send({
      accountName: 'Support team',
      partitionName: malicious,
      platformUrl: 'https://web.telegram.org',
    });

    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toContain('persist:');
    expect(created.body.data.partitionName).toBeUndefined();
    expect(created.body.data.partitionLabel).toBe('••••••••••••••••');

    const stored = await ConnectedAccount.findById(created.body.data._id).lean();
    expect(stored.partitionName).not.toBe(malicious);
    expect(stored.partitionName).toMatch(new RegExp(`^persist:user_${user._id}_`));

    const list = await request(app).get('/api/v1/accounts').set(auth);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain('persist:');
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].partitionName).toBeUndefined();
    expect(list.body.data[0].partitionLabel).toBe('••••••••••••••••');
  });

  it('rejects web edit attempts and leaves the stored account unchanged', async () => {
    const { auth } = await authFixture();
    const created = await request(app).post('/api/v1/accounts').set(auth).send({
      accountName: 'Original',
      platformUrl: 'https://web.whatsapp.com',
    });
    const before = await ConnectedAccount.findById(created.body.data._id).lean();

    const patched = await request(app)
      .patch(`/api/v1/accounts/${created.body.data._id}`)
      .set(auth)
      .send({ accountName: 'Tampered', partitionName: 'persist:tampered' });
    expect(patched.status).toBe(405);
    expect(patched.body.success).toBe(false);

    const put = await request(app)
      .put(`/api/v1/accounts/${created.body.data._id}`)
      .set(auth)
      .send({ accountName: 'Tampered' });
    expect(put.status).toBe(405);

    const after = await ConnectedAccount.findById(created.body.data._id).lean();
    expect(after.accountName).toBe('Original');
    expect(after.partitionName).toBe(before.partitionName);
  });
});
