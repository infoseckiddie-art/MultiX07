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

async function login() {
  await seedAdmin();
  const res = await request(app).post(`${prefix}/auth/login`).send({
    email: 'admin@test.local',
    password: 'AdminPass123!',
  });
  return res.body.data.accessToken;
}

describe('plan price update', () => {
  it('updates Pro plan price and public reflects', async () => {
    const token = await login();
    const create = await request(app)
      .post(`${prefix}/plans`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Pro',
        slug: 'pro',
        amount: 32000,
        currency: 'MMK',
        period: 'month',
        features: ['Unlimited'],
      });
    expect(create.status).toBe(201);
    const id = create.body.data._id;

    const patch = await request(app)
      .patch(`${prefix}/plans/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 45000 });
    expect(patch.status).toBe(200);

    const pub = await request(app).get('/api/v1/plans');
    const pro = pub.body.data.find((p) => p.slug === 'pro');
    expect(pro.amount).toBe(45000);
  });

  it('cannot delete a plan while users are assigned to it', async () => {
    const token = await login();
    const create = await request(app)
      .post(`${prefix}/plans`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Pro', slug: 'pro', amount: 32000 });
    expect(create.status).toBe(201);

    const del = await request(app)
      .delete(`${prefix}/plans/${create.body.data._id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(409);

    const list = await request(app)
      .get(`${prefix}/plans`)
      .set('Authorization', `Bearer ${token}`);
    expect(list.body.data.some((plan) => plan.slug === 'pro')).toBe(true);
  });
});
