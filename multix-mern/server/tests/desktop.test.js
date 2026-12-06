import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Plan } from '../src/models/Plan.js';
import { ConnectedAccount } from '../src/models/ConnectedAccount.js';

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
  await Plan.create({
    title: 'Pro',
    slug: 'pro',
    amount: 32000,
    maxAccounts: 0,
    active: true,
  });
});

async function createUser(overrides = {}) {
  const passwordHash = await bcrypt.hash('UserPass123!', 12);
  return User.create({
    username: `user${Math.random().toString(36).slice(2, 8)}`,
    email: `${Math.random().toString(36).slice(2, 10)}@test.local`,
    passwordHash,
    inviteCode: `TEST${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    planSlug: 'basic',
    ...overrides,
  });
}

async function activate(inviteCode, deviceId = 'device-one') {
  return request(app).post('/api/v1/desktop/activate').send({
    inviteCode,
    deviceId,
    deviceName: 'Test Desktop',
    platform: 'linux',
    appVersion: '2.0.0',
  });
}

describe('desktop invitation activation', () => {
  it('activates a user from their personal invite code and returns plan metadata', async () => {
    const user = await createUser({ inviteCode: 'WEBINVITE01' });
    const res = await activate(user.inviteCode.toLowerCase());

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.accessToken).toBe('string');
    expect(res.body.data.user).toMatchObject({
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      inviteCode: 'WEBINVITE01',
      planSlug: 'basic',
      planTitle: 'Basic',
      subscriptionPlan: 'Free',
      subscriptionExpiresAt: null,
      maxAccounts: 3,
    });
  });

  it('rejects an invalid invite code with 401', async () => {
    await createUser({ inviteCode: 'VALIDCODE1' });
    const res = await activate('NOT-A-REAL-CODE');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toBe('Invalid invitation code');
  });

  it('rejects a locked account with 403', async () => {
    const user = await createUser({
      inviteCode: 'LOCKEDCODE1',
      lockedUntil: new Date(Date.now() + 60 * 60 * 1000),
    });
    const res = await activate(user.inviteCode);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('enforces DESKTOP_MAX_DEVICES and frees the slot after logout', async () => {
    const user = await createUser({ inviteCode: 'DEVICECODE1' });

    const first = await activate(user.inviteCode, 'device-one');
    expect(first.status).toBe(200);

    const second = await activate(user.inviteCode, 'device-two');
    expect(second.status).toBe(403);
    expect(second.body.error.message).toBe(
      'Maximum active devices reached for this invitation code'
    );

    const logout = await request(app)
      .post('/api/v1/desktop/logout')
      .set('Authorization', `Bearer ${first.body.data.accessToken}`);
    expect(logout.status).toBe(200);

    const retry = await activate(user.inviteCode, 'device-two');
    expect(retry.status).toBe(200);
  });

  it('reflects live plan upgrades and expiration in /desktop/me', async () => {
    const user = await createUser({ inviteCode: 'PLANCHANGE01' });
    const activated = await activate(user.inviteCode);
    expect(activated.status).toBe(200);
    const token = activated.body.data.accessToken;

    await User.updateOne(
      { _id: user._id },
      { $set: { planSlug: 'pro', subscriptionExpiresAt: new Date(Date.now() + 86400000) } }
    );

    const upgraded = await request(app)
      .get('/api/v1/desktop/me')
      .set('Authorization', `Bearer ${token}`);
    expect(upgraded.status).toBe(200);
    expect(upgraded.body.data.user).toMatchObject({
      planSlug: 'pro',
      planTitle: 'Pro',
      subscriptionPlan: 'Pro',
      maxAccounts: 0,
    });

    await User.updateOne(
      { _id: user._id },
      { $set: { planSlug: 'pro', subscriptionExpiresAt: new Date(Date.now() - 1000) } }
    );

    const expired = await request(app)
      .get('/api/v1/desktop/me')
      .set('Authorization', `Bearer ${token}`);
    expect(expired.status).toBe(200);
    expect(expired.body.data.user).toMatchObject({
      planSlug: 'basic',
      planTitle: 'Basic',
      subscriptionPlan: 'Free',
      subscriptionExpiresAt: null,
      maxAccounts: 3,
    });
  });
});

describe('desktop connected accounts', () => {
  async function activatedUser(inviteCode) {
    const user = await createUser({ inviteCode });
    const res = await activate(user.inviteCode);
    expect(res.status).toBe(200);
    return { user, token: res.body.data.accessToken };
  }

  function auth(token) {
    return { Authorization: `Bearer ${token}` };
  }

  it('enforces the Basic 3-account limit and accepts snake_case payloads', async () => {
    const { token } = await activatedUser('ACCOUNTCODE1');

    for (let index = 0; index < 3; index += 1) {
      const res = await request(app)
        .post('/api/v1/desktop/accounts')
        .set(auth(token))
        .send({
          account_name: `Account ${index + 1}`,
          partition_name: `persist:user_account_${index + 1}`,
          platform_url: 'https://web.telegram.org',
        });
      expect(res.status).toBe(201);
    }

    const blocked = await request(app)
      .post('/api/v1/desktop/accounts')
      .set(auth(token))
      .send({
        accountName: 'Account 4',
        partitionName: 'persist:user_account_4',
        platformUrl: 'https://web.telegram.org',
      });
    expect(blocked.status).toBe(403);

    const list = await request(app)
      .get('/api/v1/desktop/accounts')
      .set(auth(token));
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(3);
    expect(list.body.meta).toMatchObject({ used: 3, max: 3, planSlug: 'basic' });
  });

  it('allows 3 accounts per platform and blocks a 4th on the same platform', async () => {
    const { token } = await activatedUser('PLATFORMCODE1');
    const platforms = [
      ['telegram', 'https://web.telegram.org'],
      ['whatsapp', 'https://web.whatsapp.com'],
      ['gmail', 'https://mail.google.com'],
      ['facebook', 'https://www.facebook.com'],
      ['messenger', 'https://www.messenger.com'],
      ['instagram', 'https://www.instagram.com'],
      ['tiktok', 'https://www.tiktok.com'],
      ['discord', 'https://discord.com/app'],
    ];

    let sequence = 0;
    for (const [platform, platformUrl] of platforms) {
      for (let index = 0; index < 3; index += 1) {
        sequence += 1;
        const res = await request(app)
          .post('/api/v1/desktop/accounts')
          .set(auth(token))
          .send({
            platform,
            accountName: `${platform} ${index + 1}`,
            partitionName: `persist:per_platform_${sequence}`,
            platformUrl,
          });
        expect(res.status).toBe(201);
      }
    }

    const blocked = await request(app)
      .post('/api/v1/desktop/accounts')
      .set(auth(token))
      .send({
        platform: 'Telegram',
        accountName: 'Telegram 4',
        partitionName: 'persist:per_platform_blocked',
        platformUrl: 'https://web.telegram.org',
      });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.message).toMatch(/per platform/i);

    const list = await request(app)
      .get('/api/v1/desktop/accounts')
      .set(auth(token));
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(24);
    expect(list.body.meta.platforms.telegram).toBe(3);
    expect(list.body.meta.platforms.whatsapp).toBe(3);
    expect(list.body.meta.platforms.discord).toBe(3);
  });

  it('prevents cross-user IDOR reads and deletes', async () => {
    const first = await activatedUser('OWNERCODE001');
    const second = await activatedUser('ATTACKER001');

    const created = await request(app)
      .post('/api/v1/desktop/accounts')
      .set(auth(first.token))
      .send({
        accountName: 'Owner account',
        partitionName: 'persist:owner_account',
        platformUrl: 'https://web.whatsapp.com',
      });
    expect(created.status).toBe(201);
    const accountId = created.body.data._id;

    const secondList = await request(app)
      .get('/api/v1/desktop/accounts')
      .set(auth(second.token));
    expect(secondList.status).toBe(200);
    expect(secondList.body.data).toHaveLength(0);

    const directDelete = await request(app)
      .delete(`/api/v1/desktop/accounts/${accountId}`)
      .set(auth(second.token));
    expect(directDelete.status).toBe(404);

    const bodyDelete = await request(app)
      .delete('/api/v1/desktop/accounts')
      .set(auth(second.token))
      .send({ id: accountId });
    expect(bodyDelete.status).toBe(404);

    const stillThere = await ConnectedAccount.findById(accountId);
    expect(stillThere).not.toBeNull();

    const ownerDelete = await request(app)
      .delete(`/api/v1/desktop/accounts/${accountId}`)
      .set(auth(first.token));
    expect(ownerDelete.status).toBe(200);
    expect(await ConnectedAccount.findById(accountId)).toBeNull();
  });
});
