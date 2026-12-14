import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import bcrypt from 'bcryptjs';
import { generateInviteCode } from '../src/utils/ids.js';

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

async function seedAdmin() {
  const passwordHash = await bcrypt.hash('AdminPass123!', 12);
  await User.create({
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
  const res = await request(app).post('/api/v1/_ops/auth/login').send({
    email: 'admin@test.local',
    password: 'AdminPass123!',
  });
  return res.body.data.accessToken;
}

describe('Landing public', () => {
  it('GET /api/v1/landing returns defaults', async () => {
    const res = await request(app).get('/api/v1/landing');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.hero.headline).toContain('Browsers');
    expect(Array.isArray(res.body.data.platformsSection.items)).toBe(true);
  });
});

describe('Landing admin RBAC', () => {
  it('requires auth', async () => {
    const res = await request(app).get('/api/v1/_ops/landing');
    expect(res.status).toBe(401);
  });
});

describe('Landing admin CRUD', () => {
  it('updates section', async () => {
    const token = await loginAdmin();
    const res = await request(app)
      .patch('/api/v1/_ops/landing/sections/hero')
      .set('Authorization', `Bearer ${token}`)
      .send({ headline: 'New Headline' });
    expect(res.status).toBe(200);
    const pub = await request(app).get('/api/v1/landing');
    expect(pub.body.data.hero.headline).toBe('New Headline');
  });

  it('creates and deletes item', async () => {
    const token = await loginAdmin();
    const create = await request(app)
      .post('/api/v1/_ops/landing/items/platforms')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Slack', category: 'messaging', iconKey: 'slack', accentColor: '#4A154B' });
    expect(create.status).toBe(201);
    const id = create.body.data._id;
    const del = await request(app)
      .delete(`/api/v1/_ops/landing/items/platforms/${id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(200);
  });

  it('reorders items', async () => {
    const token = await loginAdmin();
    const admin = await request(app).get('/api/v1/_ops/landing').set('Authorization', `Bearer ${token}`);
    const ids = admin.body.data.platformsSection.items.map((i) => i._id);
    const reversed = [...ids].reverse();
    const res = await request(app)
      .patch('/api/v1/_ops/landing/items/platforms/reorder')
      .set('Authorization', `Bearer ${token}`)
      .send({ ids: reversed });
    expect(res.status).toBe(200);
  });

  it('creates, updates, reorders and deletes a messenger platform', async () => {
    const token = await loginAdmin();

    const create = await request(app)
      .post('/api/v1/_ops/landing/items/platforms')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Messenger',
        category: 'messaging',
        iconKey: 'messenger',
        badge: 'New',
        description: 'Chat with clients in isolation',
        accentColor: '#0084FF',
      });
    expect(create.status).toBe(201);
    expect(create.body.data.iconKey).toBe('messenger');
    const id = create.body.data._id;

    const update = await request(app)
      .patch(`/api/v1/_ops/landing/items/platforms/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Facebook Messenger', iconKey: 'messenger', badge: 'Updated' });
    expect(update.status).toBe(200);
    expect(update.body.data.name).toBe('Facebook Messenger');

    const admin = await request(app).get('/api/v1/_ops/landing').set('Authorization', `Bearer ${token}`);
    const ids = admin.body.data.platformsSection.items.map((i) => i._id);
    const reordered = [id, ...ids.filter((itemId) => itemId !== id)];
    const reorder = await request(app)
      .patch('/api/v1/_ops/landing/items/platforms/reorder')
      .set('Authorization', `Bearer ${token}`)
      .send({ ids: reordered });
    expect(reorder.status).toBe(200);

    const pub = await request(app).get('/api/v1/landing');
    const first = pub.body.data.platformsSection.items[0];
    expect(first._id).toBe(id);
    expect(first.iconKey).toBe('messenger');
    expect(first.name).toBe('Facebook Messenger');

    const del = await request(app)
      .delete(`/api/v1/_ops/landing/items/platforms/${id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(200);

    const after = await request(app).get('/api/v1/landing');
    expect(after.body.data.platformsSection.items.some((item) => item._id === id)).toBe(false);
  });

  it('rejects an invalid icon key', async () => {
    const token = await loginAdmin();
    const res = await request(app)
      .post('/api/v1/_ops/landing/items/platforms')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bad Icon', category: 'messaging', iconKey: 'Messenger!' });
    expect(res.status).toBe(422);
  });

  it('allows deleting every platform so the list becomes empty', async () => {
    const token = await loginAdmin();
    const admin = await request(app).get('/api/v1/_ops/landing').set('Authorization', `Bearer ${token}`);
    const ids = admin.body.data.platformsSection.items.map((i) => i._id);
    for (const id of ids) {
      const del = await request(app)
        .delete(`/api/v1/_ops/landing/items/platforms/${id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(del.status).toBe(200);
    }
    const pub = await request(app).get('/api/v1/landing');
    expect(pub.body.data.platformsSection.items).toEqual([]);
  });

  it('rejects unsafe url', async () => {
    const token = await loginAdmin();
    const res = await request(app)
      .patch('/api/v1/_ops/landing/sections/hero')
      .set('Authorization', `Bearer ${token}`)
      .send({ primaryCtaLink: 'javascript:alert(1)' });
    expect(res.status).toBe(422);
  });

  it('resets section', async () => {
    const token = await loginAdmin();
    await request(app).patch('/api/v1/_ops/landing/sections/hero').set('Authorization', `Bearer ${token}`).send({ headline: 'Changed' });
    const res = await request(app).post('/api/v1/_ops/landing/reset').set('Authorization', `Bearer ${token}`).send({ sectionKey: 'hero' });
    expect(res.status).toBe(200);
    const pub = await request(app).get('/api/v1/landing');
    expect(pub.body.data.hero.headline).toContain('Browsers');
  });
});
