import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import env from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { Plan } from '../src/models/Plan.js';
import { TranslationUsage } from '../src/models/TranslationUsage.js';
import { clearTranslationCache, dateKeyFor } from '../src/services/translationService.js';

let mongod;
let app;
let fetchMock;

const originalEnv = {
  provider: env.TRANSLATE_PROVIDER,
  apiKey: env.AI_TRANSLATE_API_KEY,
  fallback: env.TRANSLATE_FALLBACK_GOOGLE,
  requirePro: env.TRANSLATE_REQUIRE_PRO,
  freeLimit: env.TRANSLATE_DAILY_LIMIT_FREE,
  proLimit: env.TRANSLATE_DAILY_LIMIT_PRO,
};

function jsonResponse(data, { ok = true, status = 200 } = {}) {
  return { ok, status, json: async () => data };
}

function googleResponse(text = 'translated text') {
  return jsonResponse([[[text, 'source', null, null]]]);
}

function aiResponse(text = 'translated text') {
  return jsonResponse({ choices: [{ message: { content: text } }] });
}

function useDefaultEnv() {
  env.TRANSLATE_PROVIDER = 'google';
  env.AI_TRANSLATE_API_KEY = '';
  env.TRANSLATE_FALLBACK_GOOGLE = true;
  env.TRANSLATE_REQUIRE_PRO = false;
  env.TRANSLATE_DAILY_LIMIT_FREE = 300;
  env.TRANSLATE_DAILY_LIMIT_PRO = 3000;
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri());
  app = createApp();
}, 60000);

afterAll(async () => {
  env.TRANSLATE_PROVIDER = originalEnv.provider;
  env.AI_TRANSLATE_API_KEY = originalEnv.apiKey;
  env.TRANSLATE_FALLBACK_GOOGLE = originalEnv.fallback;
  env.TRANSLATE_REQUIRE_PRO = originalEnv.requirePro;
  env.TRANSLATE_DAILY_LIMIT_FREE = originalEnv.freeLimit;
  env.TRANSLATE_DAILY_LIMIT_PRO = originalEnv.proLimit;
  await disconnectDb();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  await Plan.create({ title: 'Basic', slug: 'basic', amount: 0, maxAccounts: 3, active: true });
  await Plan.create({ title: 'Pro', slug: 'pro', amount: 32000, maxAccounts: 0, active: true });
  useDefaultEnv();
  clearTranslationCache();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function createActivatedUser(overrides = {}) {
  const user = await User.create({
    username: `user${Math.random().toString(36).slice(2, 8)}`,
    email: `${Math.random().toString(36).slice(2, 10)}@test.local`,
    passwordHash: await bcrypt.hash('UserPass123!', 12),
    inviteCode: `TEST${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    planSlug: 'basic',
    ...overrides,
  });

  const activated = await request(app).post('/api/v1/desktop/activate').send({
    inviteCode: user.inviteCode,
    deviceId: 'translate-device',
  });
  expect(activated.status).toBe(200);
  return { user, token: activated.body.data.accessToken };
}

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

describe('translation status', () => {
  it('requires desktop authentication', async () => {
    const res = await request(app).get('/api/v1/desktop/translate/status');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('reports Google mode and free quota without exposing secrets', async () => {
    env.AI_TRANSLATE_API_KEY = 'super-secret-key';
    const { token } = await createActivatedUser();

    const res = await request(app).get('/api/v1/desktop/translate/status').set(auth(token));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      mode: 'google',
      modelLabel: 'Google Translate',
      fallbackEnabled: true,
      quota: { used: 0, limit: 300, remaining: 300 },
      planEligible: true,
    });
    expect(JSON.stringify(res.body)).not.toContain('super-secret-key');
    expect(res.body.data.quota.resetsAt).toBeTruthy();
  });

  it('reports AI mode for eligible users when configured', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'test-key';
    const { token } = await createActivatedUser({ planSlug: 'pro' });

    const res = await request(app).get('/api/v1/desktop/translate/status').set(auth(token));

    expect(res.status).toBe(200);
    expect(res.body.data.mode).toBe('ai');
    expect(res.body.data.modelLabel).toBe(env.AI_TRANSLATE_MODEL);
    expect(res.body.data.planEligible).toBe(true);
    expect(res.body.data.quota.limit).toBe(3000);
  });
});

describe('Google translation', () => {
  it('normalizes language codes, translates, and caches repeated phrases', async () => {
    fetchMock.mockResolvedValue(googleResponse('你好'));
    const { token } = await createActivatedUser();

    const first = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'hello', targetLang: 'zh', tone: 'casual' });

    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      ok: true,
      translatedText: '你好',
      engine: 'google',
      cached: false,
      quota: { used: 1, limit: 300, remaining: 299 },
    });

    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('tl=zh-CN');
    expect(calledUrl).toContain('q=hello');

    const second = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'hello', targetLang: 'zh', tone: 'casual' });

    expect(second.status).toBe(200);
    expect(second.body.data.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('accepts Spanish, Arabic, and Bengali target languages', async () => {
    fetchMock.mockResolvedValue(googleResponse('translated text'));
    const { token } = await createActivatedUser();

    for (const targetLang of ['es', 'ar', 'bn']) {
      const res = await request(app)
        .post('/api/v1/desktop/translate')
        .set(auth(token))
        .send({ text: `hello ${targetLang}`, targetLang });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        translatedText: 'translated text',
        engine: 'google',
      });
      const calledUrl = String(fetchMock.mock.calls.at(-1)[0]);
      expect(calledUrl).toContain(`tl=${targetLang}`);
    }
  });

  it('rejects unsupported target languages', async () => {
    const { token } = await createActivatedUser();
    const res = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'hello', targetLang: 'xx' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('strictly validates text and context payloads', async () => {
    const { token } = await createActivatedUser();

    const tooLong = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'a'.repeat(4001), targetLang: 'en' });
    expect(tooLong.status).toBe(422);

    const tooMuchContext = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({
        text: 'hello',
        targetLang: 'en',
        context: Array.from({ length: 5 }, () => ({ role: 'them', text: 'hi' })),
      });
    expect(tooMuchContext.status).toBe(422);
  });
});

describe('AI translation and fallback', () => {
  it('uses the AI engine, passes tone/context, and caches the result', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'test-key';
    fetchMock.mockResolvedValue(aiResponse('ကျေးဇူးတင်ပါတယ်'));
    const { token } = await createActivatedUser({ planSlug: 'pro' });

    const payload = {
      text: 'thanks',
      targetLang: 'my',
      tone: 'casual',
      context: [{ role: 'them', text: 'Can you send it?' }],
    };

    const first = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send(payload);

    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      engine: 'ai',
      translatedText: 'ကျေးဇူးတင်ပါတယ်',
      cached: false,
    });

    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse(options.body);
    expect(body.model).toBe(env.AI_TRANSLATE_MODEL);
    expect(body.temperature).toBe(0.25);
    expect(body.messages[0].content).toContain('relaxed, friendly');
    expect(body.messages[0].content).toContain('Can you send it?');
    expect(body.messages[1]).toEqual({ role: 'user', content: 'thanks' });

    const second = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send(payload);
    expect(second.body.data.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('maps es, ar, and bn to full language names in the AI prompt', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'test-key';
    fetchMock.mockResolvedValue(aiResponse('translated'));
    const { token } = await createActivatedUser({ planSlug: 'pro' });

    const expectedNames = { es: 'Spanish', ar: 'Arabic', bn: 'Bengali' };
    for (const [targetLang, languageName] of Object.entries(expectedNames)) {
      const res = await request(app)
        .post('/api/v1/desktop/translate')
        .set(auth(token))
        .send({ text: `hello ${targetLang}`, targetLang });

      expect(res.status).toBe(200);
      const options = fetchMock.mock.calls.at(-1)[1];
      const body = JSON.parse(options.body);
      expect(body.messages[0].content).toContain(languageName);
    }
  });

  it('seamlessly falls back to Google when the AI request fails', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'invalid-key';
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes('/chat/completions')) {
        return jsonResponse({ error: 'unauthorized' }, { ok: false, status: 401 });
      }
      return googleResponse('fallback text');
    });

    const { user, token } = await createActivatedUser({ planSlug: 'pro' });
    const res = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'unique fallback phrase', targetLang: 'fr' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      engine: 'google-fallback',
      translatedText: 'fallback text',
      cached: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const usage = await TranslationUsage.findOne({
      userId: user._id,
      dateKey: dateKeyFor(),
    }).lean();
    expect(usage.fallbackCount).toBe(1);
    expect(usage.aiCount).toBe(0);
  });

  it('returns a clean 502 when fallback is disabled', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'invalid-key';
    env.TRANSLATE_FALLBACK_GOOGLE = false;
    fetchMock.mockResolvedValue(
      jsonResponse({ error: 'unauthorized' }, { ok: false, status: 401 })
    );

    const { token } = await createActivatedUser({ planSlug: 'pro' });
    const res = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'no fallback please', targetLang: 'es' });

    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('TRANSLATION_FAILED');
  });
});

describe('translation quota', () => {
  it('downgrades to Google when the AI daily quota is exhausted', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'test-key';
    env.TRANSLATE_DAILY_LIMIT_FREE = 1;
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes('/chat/completions')) return aiResponse('ai result');
      return googleResponse('google result');
    });

    const { token } = await createActivatedUser();

    const first = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'first phrase', targetLang: 'ja' });
    expect(first.body.data.engine).toBe('ai');

    const second = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'second phrase', targetLang: 'ja' });

    expect(second.status).toBe(200);
    expect(second.body.data.engine).toBe('google');
    expect(second.body.data.quota).toMatchObject({ limit: 1, remaining: 0 });
  });

  it('returns 429 with DAILY_QUOTA_EXCEEDED when fallback is disabled', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'test-key';
    env.TRANSLATE_FALLBACK_GOOGLE = false;
    env.TRANSLATE_DAILY_LIMIT_FREE = 1;

    const { user, token } = await createActivatedUser();
    await TranslationUsage.create({
      userId: user._id,
      dateKey: dateKeyFor(),
      count: 1,
    });

    const res = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'over quota', targetLang: 'ko' });

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('DAILY_QUOTA_EXCEEDED');
    expect(res.body.error.details).toMatchObject({ remaining: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('downgrades Free users to Google when TRANSLATE_REQUIRE_PRO is enabled', async () => {
    env.TRANSLATE_PROVIDER = 'ai';
    env.AI_TRANSLATE_API_KEY = 'test-key';
    env.TRANSLATE_REQUIRE_PRO = true;
    fetchMock.mockResolvedValue(googleResponse('free result'));

    const { token } = await createActivatedUser({ planSlug: 'basic' });

    const status = await request(app).get('/api/v1/desktop/translate/status').set(auth(token));
    expect(status.body.data.mode).toBe('google');
    expect(status.body.data.planEligible).toBe(false);

    const res = await request(app)
      .post('/api/v1/desktop/translate')
      .set(auth(token))
      .send({ text: 'hello', targetLang: 'de' });
    expect(res.status).toBe(200);
    expect(res.body.data.engine).toBe('google');
  });
});

describe('translation usage indexes', () => {
  it('defines the unique daily counter and 90-day TTL indexes', () => {
    const indexes = TranslationUsage.schema.indexes();
    expect(indexes).toContainEqual([
      { userId: 1, dateKey: 1 },
      { unique: true, background: true },
    ]);
    expect(indexes).toContainEqual([
      { updatedAt: 1 },
      { expireAfterSeconds: 60 * 60 * 24 * 90, background: true },
    ]);
  });
});
