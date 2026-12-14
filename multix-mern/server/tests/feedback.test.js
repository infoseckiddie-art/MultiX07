import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Feedback } from '../src/models/Feedback.js';
import { generateInviteCode } from '../src/utils/ids.js';

const prefix = process.env.ADMIN_API_PREFIX || '/api/v1/_ops';

let mongod;
let app;
let token;

function auth(req) {
  return req.set('Authorization', `Bearer ${token}`);
}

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
    .send({ email: 'admin@test.local', password: 'AdminPass123!' });
  token = res.body.data.accessToken;
});

describe('feedback status filtering', () => {
  it('lists all, new and read feedback with the same status values', async () => {
    const unread = await Feedback.create({ username: 'unread', message: 'hello world' });
    const read = await Feedback.create({ username: 'read', message: 'hello again', status: 'read' });

    const all = await auth(request(app).get(`${prefix}/feedbacks`));
    expect(all.status).toBe(200);
    expect(all.body.data.map((item) => item._id).sort()).toEqual(
      [unread._id.toString(), read._id.toString()].sort()
    );

    const newItems = await auth(request(app).get(`${prefix}/feedbacks?status=new`));
    expect(newItems.status).toBe(200);
    expect(newItems.body.data.map((item) => item._id)).toEqual([unread._id.toString()]);

    const readItems = await auth(request(app).get(`${prefix}/feedbacks?status=read`));
    expect(readItems.status).toBe(200);
    expect(readItems.body.data.map((item) => item._id)).toEqual([read._id.toString()]);
  });

  it('moves feedback between new and read via the update endpoint', async () => {
    const feedback = await Feedback.create({ username: 'toggle', message: 'toggle me' });

    const markRead = await auth(
      request(app).patch(`${prefix}/feedbacks/${feedback._id}`).send({ status: 'read' })
    );
    expect(markRead.status).toBe(200);
    expect(markRead.body.data.status).toBe('read');

    const newAfterRead = await auth(request(app).get(`${prefix}/feedbacks?status=new`));
    expect(newAfterRead.body.data).toHaveLength(0);
    const readAfterRead = await auth(request(app).get(`${prefix}/feedbacks?status=read`));
    expect(readAfterRead.body.data.map((item) => item._id)).toEqual([feedback._id.toString()]);

    const markUnread = await auth(
      request(app).patch(`${prefix}/feedbacks/${feedback._id}`).send({ status: 'new' })
    );
    expect(markUnread.status).toBe(200);
    expect(markUnread.body.data.status).toBe('new');

    const newAfterUnread = await auth(request(app).get(`${prefix}/feedbacks?status=new`));
    expect(newAfterUnread.body.data.map((item) => item._id)).toEqual([feedback._id.toString()]);
  });

  it('treats legacy isRead documents as new/read and normalizes their status', async () => {
    const collection = mongoose.connection.db.collection('feedbacks');
    await collection.insertOne({
      username: 'legacy-read',
      message: 'old read message',
      isRead: true,
      createdAt: new Date(),
    });
    await collection.insertOne({
      username: 'legacy-new',
      message: 'old unread message',
      isRead: false,
      createdAt: new Date(),
    });

    const newItems = await auth(request(app).get(`${prefix}/feedbacks?status=new`));
    expect(newItems.status).toBe(200);
    expect(newItems.body.data.map((item) => item.username)).toEqual(['legacy-new']);
    expect(newItems.body.data[0].status).toBe('new');

    const readItems = await auth(request(app).get(`${prefix}/feedbacks?status=read`));
    expect(readItems.status).toBe(200);
    expect(readItems.body.data.map((item) => item.username)).toEqual(['legacy-read']);
    expect(readItems.body.data[0].status).toBe('read');

    const all = await auth(request(app).get(`${prefix}/feedbacks?status=all`));
    expect(all.status).toBe(200);
    expect(all.body.data).toHaveLength(2);
  });
});
