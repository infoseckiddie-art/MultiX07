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

describe('admin auth crash regression', () => {
  it('returns 401 JSON on bad credentials and health stays 200', async () => {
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
