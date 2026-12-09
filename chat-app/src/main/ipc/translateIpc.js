/* =============================================================
   main/ipc/translateIpc.js
   Main-process translation + translator settings.

   Canonical payload for `translate:text`:
     { text, targetLang, sourceLang?, tone?, context?, mode? }
   The legacy { from, to, text } shape is still accepted so older
   callers keep working, but everything is normalized in the service.

   Every handler validates the calling frame against the trusted app /
   Telegram / WhatsApp origins, caps input size, and applies a per-sender
   rate limit before doing any network or paid work.
============================================================ */

const { z } = require('zod');
const { app } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const {
  configure,
  translateDetailed,
  translateTextToEnglish,
  getTranslatorSettings,
  setTranslatorSettings,
  getCloudStatus,
  validateByokBaseUrl,
} = require('../services/translator');

const MAX_TEXT_LENGTH = 8000;

const RENDERER_ROOT_URL = pathToFileURL(path.join(__dirname, '..', '..', 'renderer')).href;

// Only the exact Telegram/WhatsApp web hosts may call translation directly.
const TRUSTED_TRANSLATION_HOSTS = new Set(['web.telegram.org', 'web.whatsapp.com']);

// Per-sender throttle: 120 translation requests per 10 seconds. This is well
// above normal conversation scans but caps runaway/abusive callers.
const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX = 120;
const rateBuckets = new Map();

const ContextItem = z.object({
  role: z.enum(['me', 'them']).optional().default('them'),
  text: z.string().trim().min(1).max(240),
});

const TranslateBody = z.object({
  text: z.string().max(MAX_TEXT_LENGTH),
  targetLang: z.string().trim().min(1).max(20).optional(),
  sourceLang: z.string().trim().min(1).max(20).optional(),
  from: z.string().trim().min(1).max(20).optional(),
  to: z.string().trim().min(1).max(20).optional(),
  tone: z.enum(['auto', 'business', 'casual']).optional(),
  mode: z.enum(['cloud', 'standard', 'byok']).optional(),
  context: z.array(ContextItem).max(4).optional(),
});

const ToEnglishBody = z.object({
  text: z.string().max(MAX_TEXT_LENGTH),
});

const SettingsBody = z.object({
  mode: z.enum(['cloud', 'standard', 'byok']).optional(),
  tone: z.enum(['auto', 'business', 'casual']).optional(),
  byokBaseUrl: z.string().trim().max(500).optional(),
  byokModel: z.string().trim().max(160).optional(),
  apiKey: z.string().max(500).optional(),
  clearApiKey: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if (!value.byokBaseUrl) return;
  try {
    validateByokBaseUrl(value.byokBaseUrl);
  } catch (err) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['byokBaseUrl'],
      message: err && err.message ? String(err.message) : 'Invalid BYOK base URL',
    });
  }
});

const TestBody = z.object({
  text: z.string().trim().min(1).max(1000).optional(),
  targetLang: z.string().trim().min(1).max(20).optional(),
  sourceLang: z.string().trim().min(1).max(20).optional(),
  tone: z.enum(['auto', 'business', 'casual']).optional(),
  mode: z.enum(['cloud', 'standard', 'byok']).optional(),
});

const SAMPLE_BURMESE = 'နေကောင်းလားဗျ၊ ဒီနေ့ အလုပ်တွေ အဆင်ပြေရဲ့လား';

function isTrustedSender(event) {
  try {
    const frameUrl = event && event.senderFrame && event.senderFrame.url;
    const url = frameUrl
      || (event && event.sender && typeof event.sender.getURL === 'function' ? event.sender.getURL() : '');
    if (!url) return false;

    const parsed = new URL(url);
    if (parsed.protocol === 'file:') {
      return parsed.href === RENDERER_ROOT_URL || parsed.href.startsWith(`${RENDERER_ROOT_URL}/`);
    }

    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'https:' && TRUSTED_TRANSLATION_HOSTS.has(host)) return true;

    if (!app.isPackaged) {
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return true;
        if (process.env.ELECTRON_RENDERER_URL) {
          try {
            if (host === new URL(process.env.ELECTRON_RENDERER_URL).hostname.toLowerCase()) return true;
          } catch { /* ignore malformed dev URL */ }
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

function checkRateLimit(senderId) {
  const key = String(senderId === undefined || senderId === null ? 'unknown' : senderId);
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;

  if (rateBuckets.size > 200) {
    for (const [id, value] of rateBuckets) {
      if (now >= value.resetAt) rateBuckets.delete(id);
    }
  }
  return bucket.count <= RATE_LIMIT_MAX;
}

function guard(event, { rateLimit = true } = {}) {
  if (!isTrustedSender(event)) {
    return {
      ok: false,
      response: {
        success: false,
        error: 'Translation is not available for this origin',
        code: 'FORBIDDEN_SENDER',
      },
    };
  }
  if (rateLimit && !checkRateLimit(event && event.sender ? event.sender.id : null)) {
    return {
      ok: false,
      response: {
        success: false,
        error: 'Too many translation requests. Please slow down.',
        code: 'RATE_LIMITED',
      },
    };
  }
  return { ok: true };
}

function register(ipcMain, wrap, { apiClient, sessionStore }) {
  const channels = [];

  configure({ apiClient, sessionStore });

  // Event-aware wrapper: the shared `wrap` intentionally hides the IPC event,
  // so translation handlers get it via a closure and keep the same envelopes.
  const handle = (channel, handler) => {
    ipcMain.handle(channel, (event, ...args) => wrap(() => handler(event, ...args))());
    channels.push(channel);
  };

  handle('translate:text', async (event, raw = {}) => {
    const allowed = guard(event);
    if (!allowed.ok) return allowed.response;

    const parsed = TranslateBody.parse(raw);
    const targetLang = parsed.targetLang || parsed.to || 'en';
    const sourceLang = parsed.sourceLang || parsed.from || 'auto';
    const result = await translateDetailed({
      text: parsed.text,
      targetLang,
      sourceLang,
      tone: parsed.tone,
      mode: parsed.mode,
      context: parsed.context || [],
    });
    if (!result.translatedText) {
      return {
        success: false,
        error: `translation returned empty text for ${sourceLang}->${targetLang}`,
        code: 'TRANSLATION_EMPTY',
      };
    }
    return {
      success: true,
      data: {
        text: result.translatedText,
        translatedText: result.translatedText,
        targetLang,
        sourceLang,
        engine: result.engine,
        cached: result.cached,
        quota: result.quota || null,
      },
    };
  });

  handle('translate:text-to-english', async (event, raw = {}) => {
    const allowed = guard(event);
    if (!allowed.ok) return allowed.response;

    const parsed = ToEnglishBody.parse(raw);
    const out = await translateTextToEnglish(parsed.text);
    if (parsed.text && !out) {
      return {
        success: false,
        error: 'translation returned empty text for my->en',
        code: 'TRANSLATION_EMPTY',
      };
    }
    return { success: true, data: { text: out } };
  });

  handle('translate:settings:get', async (event) => {
    const allowed = guard(event, { rateLimit: false });
    if (!allowed.ok) return allowed.response;
    return { success: true, data: { settings: getTranslatorSettings() } };
  });

  handle('translate:settings:set', async (event, raw = {}) => {
    const allowed = guard(event, { rateLimit: false });
    if (!allowed.ok) return allowed.response;

    const parsed = SettingsBody.parse(raw);
    const settings = setTranslatorSettings(parsed);
    return { success: true, data: { settings } };
  });

  handle('translate:status', async (event) => {
    const allowed = guard(event, { rateLimit: false });
    if (!allowed.ok) return allowed.response;

    try {
      const status = await getCloudStatus();
      return { success: true, data: { status } };
    } catch (err) {
      return {
        success: false,
        offline: true,
        error: err && err.message ? String(err.message) : 'Translation status unavailable',
        code: err && err.code ? err.code : 'STATUS_UNAVAILABLE',
      };
    }
  });

  handle('translate:test', async (event, raw = {}) => {
    const allowed = guard(event);
    if (!allowed.ok) return allowed.response;

    const parsed = TestBody.parse(raw);
    const text = parsed.text || SAMPLE_BURMESE;
    const startedAt = Date.now();
    const result = await translateDetailed({
      text,
      targetLang: parsed.targetLang || 'en',
      sourceLang: parsed.sourceLang || 'my',
      tone: parsed.tone,
      mode: parsed.mode,
    });
    return {
      success: true,
      data: {
        translatedText: result.translatedText,
        engine: result.engine,
        cached: result.cached,
        quota: result.quota || null,
        ms: Date.now() - startedAt,
        text,
      },
    };
  });

  return { channels };
}

module.exports = { register };
