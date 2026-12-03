import env from '../config/env.js';
import logger from '../config/logger.js';
import { TranslationUsage } from '../models/TranslationUsage.js';
import { AppError, badRequest } from '../utils/AppError.js';
import { sha256 } from '../utils/ids.js';

const SUPPORTED_LANGUAGES = [
  'en',
  'my',
  'zh-CN',
  'ru',
  'ja',
  'ko',
  'th',
  'vi',
  'fr',
  'de',
  'es',
  'ar',
  'bn',
  'hi',
];

const LANGUAGE_SET = new Set(SUPPORTED_LANGUAGES);

// Full language names used by the AI prompt (never expose raw codes).
const LANGUAGE_NAMES = {
  en: 'English',
  my: 'Burmese (Myanmar)',
  'zh-CN': 'Simplified Chinese',
  ru: 'Russian',
  ja: 'Japanese',
  ko: 'Korean',
  th: 'Thai',
  vi: 'Vietnamese',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  ar: 'Arabic',
  bn: 'Bengali',
  hi: 'Hindi',
};

// Google Translate target codes for languages whose internal code differs.
const GOOGLE_LANGUAGE_CODES = {
  'zh-CN': 'zh-CN',
  es: 'es',
  ar: 'ar',
  bn: 'bn',
};

// Natural spoken-register guidance for languages with context-sensitive formality.
const REGISTER_GUIDANCE = {
  es: 'For Spanish, use natural spoken Spanish and choose tú or usted based on the relationship and context.',
  ar: 'For Arabic, use natural conversational Arabic with a polite register appropriate to the relationship and context.',
  bn: 'For Bengali, use natural spoken Bengali and choose তুমি or আপনি based on the relationship and context.',
};

const GOOGLE_TIMEOUT_MS = 8000;
const CACHE_MAX_ENTRIES = 2000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const GOOGLE_ENDPOINTS = [
  'https://translate.googleapis.com/translate_a/single',
  'https://translate.google.com/translate_a/single',
];

const TONE_INSTRUCTIONS = {
  auto: 'Match the original message mood and context naturally.',
  business: 'Use polite, professional wording suitable for a business chat.',
  casual: 'Use relaxed, friendly everyday wording.',
};

const translationCache = new Map();

export function normalizeLanguageCode(input) {
  if (typeof input !== 'string') return null;
  const code = input.trim().replace(/_/g, '-').toLowerCase();
  if (!code) return null;
  if (code === 'zh' || code.startsWith('zh-')) return 'zh-CN';
  if (LANGUAGE_SET.has(code)) return code;
  const base = code.split('-')[0];
  return LANGUAGE_SET.has(base) ? base : null;
}

export function googleLanguageCode(input) {
  return GOOGLE_LANGUAGE_CODES[input] || input;
}

export function isAiConfigured() {
  return Boolean(env.AI_TRANSLATE_API_KEY);
}

export function getEffectiveProvider() {
  return env.TRANSLATE_PROVIDER === 'ai' && isAiConfigured() ? 'ai' : 'google';
}

export function getModelForProvider(provider) {
  return provider === 'ai' ? env.AI_TRANSLATE_MODEL : 'google';
}

function normalizeCacheText(text) {
  return String(text).trim().replace(/\s+/g, ' ').toLowerCase();
}

function contextHash(context) {
  if (!Array.isArray(context) || context.length === 0) return '0';
  const normalized = context.map((item) => ({
    role: item.role,
    text: String(item.text).trim(),
  }));
  return sha256(JSON.stringify(normalized)).slice(0, 16);
}

function cacheKey({ provider, model, tone, targetLang, text, context }) {
  return [provider, model, tone, targetLang, normalizeCacheText(text), contextHash(context)].join(
    ':'
  );
}

function readCache(key) {
  const entry = translationCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    translationCache.delete(key);
    return null;
  }
  translationCache.delete(key);
  translationCache.set(key, entry);
  return entry.value;
}

function writeCache(key, value) {
  if (translationCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey !== undefined) translationCache.delete(oldestKey);
  }
  translationCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function clearTranslationCache() {
  translationCache.clear();
}

export function hasCachedTranslation({ provider, tone = 'auto', targetLang, text, context = [] }) {
  const model = getModelForProvider(provider);
  const key = cacheKey({ provider, model, tone, targetLang, text, context });
  return Boolean(readCache(key));
}

function buildSystemPrompt(targetLang, tone, context) {
  const languageName = LANGUAGE_NAMES[targetLang] || targetLang;
  const lines = [
    'You are a native-level real-time chat translator.',
    `Translate ONLY the user message into natural, idiomatic ${languageName} as a native speaker would say it in a real chat. Never produce a stiff literal translation.`,
    'Preserve emotional attitude, politeness level, urgency, humor, sarcasm, and implied intent.',
    'Use natural spoken particles when appropriate (for example Burmese နော်/ဗျ/ရှင့်/ပါ, Chinese 您/你, Thai ครับ/ค่ะ, and natural Japanese/Korean politeness).',
    `Tone: ${TONE_INSTRUCTIONS[tone] || TONE_INSTRUCTIONS.auto}`,
  ];

  if (REGISTER_GUIDANCE[targetLang]) {
    lines.push(REGISTER_GUIDANCE[targetLang]);
  }

  lines.push(
    'Use the conversation context ONLY to disambiguate pronouns, formality, and intent. Never translate, quote, or repeat context lines.',
    'Preserve emojis, URLs, @mentions, numbers, prices, brand names, and code snippets exactly.',
    'Return ONLY the translated text with no quotes, markdown, labels, or commentary.'
  );

  if (Array.isArray(context) && context.length > 0) {
    lines.push('', 'Recent conversation context (reference only, do not translate):');
    for (const item of context) {
      lines.push(`${item.role === 'me' ? 'me' : 'them'}: ${item.text}`);
    }
  }

  return lines.join('\n');
}

function cleanOutput(value) {
  let out = String(value).trim();
  if (out.startsWith('```')) {
    out = out
      .replace(/^```[^\n]*\n?/, '')
      .replace(/```$/, '')
      .trim();
  }

  const quotePairs = [
    ['"', '"'],
    ["'", "'"],
    ['“', '”'],
    ['‘', '’'],
  ];

  for (const [open, close] of quotePairs) {
    if (out.length >= 2 && out.startsWith(open) && out.endsWith(close)) {
      out = out.slice(open.length, out.length - close.length).trim();
      break;
    }
  }

  return out;
}

export async function callAiTranslator({ text, targetLang, tone = 'auto', context = [] }) {
  const baseUrl = env.AI_TRANSLATE_BASE_URL.replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.AI_TRANSLATE_API_KEY}`,
    },
    body: JSON.stringify({
      model: env.AI_TRANSLATE_MODEL,
      temperature: 0.25,
      messages: [
        { role: 'system', content: buildSystemPrompt(targetLang, tone, context) },
        { role: 'user', content: text },
      ],
    }),
    signal: AbortSignal.timeout(env.AI_TRANSLATE_TIMEOUT_MS),
  });

  if (!response.ok) {
    const error = new Error(`AI translator responded with ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json().catch(() => null);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    const error = new Error('AI translator returned an invalid response');
    error.status = 502;
    throw error;
  }

  return cleanOutput(content);
}

async function requestGoogleTranslator(endpoint, { text, targetLang }) {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: googleLanguageCode(targetLang),
    dt: 't',
    q: text,
  });

  const response = await fetch(`${endpoint}?${params.toString()}`, {
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Google translator responded with ${response.status}`);
  }

  const data = await response.json().catch(() => null);
  const segments = Array.isArray(data?.[0]) ? data[0] : null;
  if (!segments) throw new Error('Google translator returned an invalid response');

  const translatedText = segments
    .map((segment) => (Array.isArray(segment) ? segment[0] : ''))
    .filter(Boolean)
    .join('');

  if (!translatedText) throw new Error('Google translator returned an empty translation');
  return translatedText;
}

export async function callGoogleTranslator({ text, targetLang }) {
  let lastError = null;
  for (const endpoint of GOOGLE_ENDPOINTS) {
    try {
      return await requestGoogleTranslator(endpoint, { text, targetLang });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Google translator is unavailable');
}

function providerError(error) {
  if (error instanceof AppError) return error;
  return new AppError(502, 'TRANSLATION_FAILED', 'Translation service is temporarily unavailable');
}

export async function translate({ text, targetLang, tone = 'auto', context = [], provider }) {
  const normalizedTarget = normalizeLanguageCode(targetLang);
  if (!normalizedTarget) throw badRequest('Unsupported target language');

  const effectiveProvider = provider || getEffectiveProvider();
  const model = getModelForProvider(effectiveProvider);
  const key = cacheKey({
    provider: effectiveProvider,
    model,
    tone,
    targetLang: normalizedTarget,
    text,
    context,
  });

  const cached = readCache(key);
  if (cached) return { ...cached, cached: true };

  if (effectiveProvider === 'ai') {
    try {
      const translatedText = await callAiTranslator({
        text,
        targetLang: normalizedTarget,
        tone,
        context,
      });
      const result = { translatedText, engine: 'ai' };
      writeCache(key, result);
      return { ...result, cached: false };
    } catch (error) {
      if (!env.TRANSLATE_FALLBACK_GOOGLE) throw providerError(error);

      logger.warn(
        { provider: 'ai', status: error?.status || 0 },
        'AI translation failed; using Google fallback'
      );

      let translatedText;
      try {
        translatedText = await callGoogleTranslator({
          text,
          targetLang: normalizedTarget,
        });
      } catch (googleError) {
        throw providerError(googleError);
      }

      const result = { translatedText, engine: 'google-fallback' };
      writeCache(key, result);
      return { ...result, cached: false };
    }
  }

  try {
    const translatedText = await callGoogleTranslator({
      text,
      targetLang: normalizedTarget,
    });
    const result = { translatedText, engine: 'google' };
    writeCache(key, result);
    return { ...result, cached: false };
  } catch (error) {
    throw providerError(error);
  }
}

export function dateKeyFor(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function nextQuotaReset(date = new Date()) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0)
  );
}

export async function getUsage(userId, date = new Date()) {
  const doc = await TranslationUsage.findOne({
    userId,
    dateKey: dateKeyFor(date),
  }).lean();

  return {
    count: doc?.count || 0,
    aiCount: doc?.aiCount || 0,
    fallbackCount: doc?.fallbackCount || 0,
    charsTotal: doc?.charsTotal || 0,
  };
}

export async function recordUsage(
  userId,
  { chars = 0, engine, cached = false, date = new Date() } = {}
) {
  const dateKey = dateKeyFor(date);
  const inc = {
    count: 1,
    charsTotal: Math.max(0, Number(chars) || 0),
  };
  if (engine === 'ai' && !cached) inc.aiCount = 1;
  if (engine === 'google-fallback') inc.fallbackCount = 1;

  const doc = await TranslationUsage.findOneAndUpdate(
    { userId, dateKey },
    {
      $inc: inc,
      $setOnInsert: { userId, dateKey },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();

  return {
    count: doc?.count || 0,
    aiCount: doc?.aiCount || 0,
    fallbackCount: doc?.fallbackCount || 0,
    charsTotal: doc?.charsTotal || 0,
  };
}
