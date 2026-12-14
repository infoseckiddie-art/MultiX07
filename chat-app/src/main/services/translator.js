/* =============================================================
   main/services/translator.js
   Main-process translation pipeline with three modes:

     cloud    - MultiX backend proxy (desktop JWT), auto-falls back
                to direct Google Translate when the server is
                unreachable or rejects the request.
     standard - Direct provider fallback from the main process.
     byok     - Optional personal OpenAI-compatible endpoint with a
                safeStorage-encrypted API key.

   The free failover chain is google-gtx -> lingva -> mymemory. Optional
   gemini/azure slots stay dormant unless their API keys are present.

   Includes a shared in-memory LRU cache (Map, max 800 entries)
   keyed by `${mode}:${tone}:${targetLang}:${normalizedText}`.
   This module stays strictly inside the Electron main process.
============================================================= */

const { app, net } = require('electron');
const nodeNet = require('node:net');
const { isSecureOrLoopbackUrl } = require('../urlSecurity');

const GOOGLE_BASE = 'https://translate.googleapis.com/translate_a/single';
const MYMEMORY_BASE = 'https://api.mymemory.translated.net/get';
const LINGVA_BASE = String(process.env.MULTIX_LINGVA_URL || 'https://lingva.ml/api/v1').replace(/\/+$/, '');
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const AZURE_TRANSLATOR_ENDPOINT = String(
  process.env.AZURE_TRANSLATOR_ENDPOINT || 'https://api.cognitive.microsofttranslator.com'
).replace(/\/+$/, '');
const TIMEOUT_MS = 8000;
const CLOUD_TIMEOUT_MS = 12000;
const CACHE_MAX = 800;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const CONFIG_PREF_KEY = 'translator.settings';
const BYOK_SECRET_KEY = 'translator.byok';
const DEFAULT_BYOK_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_BYOK_MODEL = 'gpt-4o-mini';

const MODES = new Set(['cloud', 'standard', 'byok']);
const TONES = new Set(['auto', 'business', 'casual']);
const DEFAULT_SETTINGS = {
  mode: 'cloud',
  tone: 'auto',
  byokBaseUrl: DEFAULT_BYOK_BASE_URL,
  byokModel: DEFAULT_BYOK_MODEL,
};

const SUPPORTED_LANGUAGES = new Set([
  'en', 'my', 'zh-cn', 'ru', 'ja', 'ko', 'th', 'vi', 'fr', 'de', 'es', 'ar', 'bn', 'hi',
]);

const LANGUAGE_ALIASES = {
  vn: 'vi',
  cn: 'zh-cn',
  zh: 'zh-cn',
  'zh-cn': 'zh-cn',
  'zh-hans': 'zh-cn',
  'zh-sg': 'zh-cn',
  'zh-hant': 'zh-cn',
  'zh-tw': 'zh-cn',
};

// Full language names used by the AI prompt (never expose raw codes).
const LANGUAGE_NAMES = {
  en: 'English',
  my: 'Burmese (Myanmar)',
  'zh-cn': 'Simplified Chinese',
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
  'zh-cn': 'zh-CN',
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

const TONE_INSTRUCTIONS = {
  auto: 'Match the original message mood and context naturally.',
  business: 'Use polite, professional wording suitable for a business chat.',
  casual: 'Use relaxed, friendly everyday wording.',
};

let apiClientRef = null;
let sessionStoreRef = null;

function configure({ apiClient, sessionStore } = {}) {
  if (apiClient) apiClientRef = apiClient;
  if (sessionStore) sessionStoreRef = sessionStore;
}

function getSessionStore() {
  if (!sessionStoreRef) sessionStoreRef = require('./sessionStore');
  return sessionStoreRef;
}

function isDev() {
  try {
    return !app.isPackaged;
  } catch {
    return process.env.NODE_ENV !== 'production';
  }
}

function normalizeLangCode(value, fallback = 'en') {
  const raw = String(value || '').trim().toLowerCase().replace(/_/g, '-');
  if (!raw) return fallback;
  const mapped = LANGUAGE_ALIASES[raw] || LANGUAGE_ALIASES[raw.split('-')[0]] || raw.split('-')[0];
  return SUPPORTED_LANGUAGES.has(mapped) ? mapped : fallback;
}

function providerLangCode(value) {
  return GOOGLE_LANGUAGE_CODES[value] || value;
}

function normalizeSourceLang(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw || raw === 'auto') return 'auto';
  return normalizeLangCode(raw, 'auto');
}

function normalizeMode(value) {
  const mode = String(value || '').trim().toLowerCase();
  return MODES.has(mode) ? mode : DEFAULT_SETTINGS.mode;
}

function normalizeTone(value) {
  const tone = String(value || '').trim().toLowerCase();
  return TONES.has(tone) ? tone : DEFAULT_SETTINGS.tone;
}

function normalizeText(text) {
  return String(text || '').trim().replace(/\s+/g, ' ');
}

function normalizeContext(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .slice(-4)
    .map((item) => ({
      role: item.role === 'me' ? 'me' : 'them',
      text: String(item.text).trim().slice(0, 240),
    }));
}

/* ---- BYOK URL safety ---- */

function isForbiddenByokHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host === 'localhost.localdomain') return true;
  if (host.endsWith('.internal') || host.endsWith('.local') || host === 'metadata.google.internal') return true;

  const family = nodeNet.isIP(host);
  if (family === 4) {
    const parts = host.split('.').map((part) => Number(part));
    if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }

  if (family === 6) {
    const lower = host.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true;
    if (/^fe[89ab][0-9a-f]:/.test(lower)) return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (nodeNet.isIP(mapped) === 4) return isForbiddenByokHost(mapped);
      const groups = mapped.split(':');
      if (groups.length >= 2) {
        const hi = parseInt(groups[groups.length - 2], 16);
        const lo = parseInt(groups[groups.length - 1], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          const dotted = [
            (hi >> 8) & 0xff,
            hi & 0xff,
            (lo >> 8) & 0xff,
            lo & 0xff,
          ].join('.');
          return isForbiddenByokHost(dotted);
        }
      }
    }
    return false;
  }

  return false;
}

// Validates a user-supplied OpenAI-compatible endpoint before an API key is
// ever attached. Requires HTTPS and rejects loopback/private/metadata hosts.
function validateByokBaseUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    const error = new Error('BYOK base URL is required');
    error.code = 'BYOK_INVALID_BASE_URL';
    throw error;
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    const error = new Error('BYOK base URL is not a valid URL');
    error.code = 'BYOK_INVALID_BASE_URL';
    throw error;
  }

  if (!isSecureOrLoopbackUrl(url.href)) {
    const error = new Error(
      'BYOK base URL must use https:// (http:// is allowed only for localhost/127.0.0.1)'
    );
    error.code = 'BYOK_INVALID_BASE_URL';
    throw error;
  }
  if (url.username || url.password) {
    const error = new Error('BYOK base URL must not contain credentials');
    error.code = 'BYOK_INVALID_BASE_URL';
    throw error;
  }
  if (url.search || url.hash) {
    const error = new Error('BYOK base URL must not contain a query string or fragment');
    error.code = 'BYOK_INVALID_BASE_URL';
    throw error;
  }
  if (isForbiddenByokHost(url.hostname)) {
    const error = new Error('BYOK base URL must not target localhost, private networks, or link-local addresses');
    error.code = 'BYOK_INVALID_BASE_URL';
    throw error;
  }

  return url.toString().replace(/\/+$/, '');
}

/* ---- translator settings (mode/tone persisted, byok key encrypted) ---- */

function maskApiKey(value) {
  const key = String(value || '');
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 3)}••••${key.slice(-4)}`;
}

function readByokSecret() {
  try {
    const secret = getSessionStore().getSecurePref(BYOK_SECRET_KEY, {});
    return secret && typeof secret.apiKey === 'string' ? secret.apiKey : '';
  } catch {
    return '';
  }
}

function getTranslatorSettings() {
  let stored = {};
  try {
    stored = getSessionStore().getPref(CONFIG_PREF_KEY, {}) || {};
  } catch {
    stored = {};
  }
  const apiKey = readByokSecret();
  let byokBaseUrl = String(stored.byokBaseUrl || DEFAULT_BYOK_BASE_URL).trim() || DEFAULT_BYOK_BASE_URL;
  try {
    byokBaseUrl = validateByokBaseUrl(byokBaseUrl);
  } catch {
    byokBaseUrl = DEFAULT_BYOK_BASE_URL;
  }
  return {
    mode: normalizeMode(stored.mode),
    tone: normalizeTone(stored.tone),
    byokBaseUrl,
    byokModel: String(stored.byokModel || DEFAULT_BYOK_MODEL).trim() || DEFAULT_BYOK_MODEL,
    hasApiKey: Boolean(apiKey),
    apiKeyMasked: maskApiKey(apiKey),
  };
}

function setTranslatorSettings(partial = {}) {
  const sessionStore = getSessionStore();
  const current = getTranslatorSettings();
  let byokBaseUrl = current.byokBaseUrl;
  if (partial.byokBaseUrl !== undefined) {
    const raw = String(partial.byokBaseUrl || '').trim();
    byokBaseUrl = raw ? validateByokBaseUrl(raw) : DEFAULT_BYOK_BASE_URL;
  }
  const next = {
    mode: partial.mode === undefined ? current.mode : normalizeMode(partial.mode),
    tone: partial.tone === undefined ? current.tone : normalizeTone(partial.tone),
    byokBaseUrl,
    byokModel: partial.byokModel === undefined
      ? current.byokModel
      : String(partial.byokModel || '').trim() || DEFAULT_BYOK_MODEL,
  };

  sessionStore.setPref(CONFIG_PREF_KEY, next);

  if (partial.apiKey !== undefined && String(partial.apiKey).trim()) {
    sessionStore.setSecurePref(BYOK_SECRET_KEY, { apiKey: String(partial.apiKey).trim() });
  }
  if (partial.clearApiKey === true) {
    sessionStore.deleteSecurePref(BYOK_SECRET_KEY);
  }

  return getTranslatorSettings();
}

/* ---- LRU cache (Map preserves insertion order) ---- */

const cache = new Map();

function cacheKey(mode, tone, targetLang, text) {
  return `${mode}:${tone}:${targetLang}:${normalizeText(text)}`;
}

function cacheGet(key) {
  if (!cache.has(key)) return null;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

function clearCache() {
  cache.clear();
}

/* ---- HTTP helpers ---- */

async function fetchJson(url, label, ms = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await net.fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json,text/plain,*/*',
      },
    });

    const body = await response.text();
    if (!response.ok) {
      if (isDev()) {
        console.error(`[translator] ${label} HTTP ${response.status}: ${body.slice(0, 140)}`);
      }
      return null;
    }

    const trimmed = body.trim();
    if (!trimmed || trimmed.startsWith('<') || /^<!doctype/i.test(trimmed)) {
      if (isDev()) {
        console.error(`[translator] ${label} returned non-JSON (HTTP ${response.status})`);
      }
      return null;
    }

    try {
      return JSON.parse(trimmed);
    } catch (err) {
      if (isDev()) {
        console.error(`[translator] ${label} JSON parse failed:`, err && err.message ? err.message : err);
      }
      return null;
    }
  } catch (err) {
    if (isDev()) {
      const message = err && err.name === 'AbortError'
        ? `timed out after ${ms}ms`
        : (err && err.message ? err.message : String(err));
      console.error(`[translator] ${label} fetch failed:`, message);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractGoogle(data) {
  if (typeof data === 'string') return data.trim();
  if (!Array.isArray(data) || data.length === 0) return '';
  const first = data[0];
  if (typeof first === 'string') return first.trim();
  if (Array.isArray(first)) {
    // clients5 / dict-chrome-ex: ["translated", "detected"] (array of strings)
    if (typeof first[0] === 'string') return String(first[0]).trim();
    // gtx single: [["part one", ...], ["part two", ...], ...]
    const joined = first
      .map((item) => (Array.isArray(item) ? (item[0] || '') : typeof item === 'string' ? item : ''))
      .join('')
      .trim();
    if (joined) return joined;
    // Occasionally nested one level deeper.
    const nested = first[0];
    if (Array.isArray(nested) && typeof nested[0] === 'string') return String(nested[0]).trim();
  }
  return '';
}

async function googleTranslate(text, to) {
  const url =
    GOOGLE_BASE +
    '?client=gtx' +
    '&sl=auto' +
    '&tl=' + encodeURIComponent(providerLangCode(to)) +
    '&dt=t' +
    '&q=' + encodeURIComponent(text);
  const data = await fetchJson(url, 'google-gtx');
  if (!data) return '';
  return extractGoogle(data);
}

function lingvaLangCode(value) {
  const code = providerLangCode(value);
  return code === 'zh-CN' ? 'zh' : code;
}

async function lingvaTranslate(text, from, to) {
  const source = from && from !== 'auto' ? lingvaLangCode(from) : 'auto';
  const url = `${LINGVA_BASE}/${encodeURIComponent(source)}/${encodeURIComponent(lingvaLangCode(to))}/${encodeURIComponent(text)}`;
  const data = await fetchJson(url, 'lingva');
  if (!data || typeof data.translation !== 'string') return '';
  return data.translation.trim();
}

function geminiApiKey() {
  return String(process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || '').trim();
}

async function geminiTranslate(text, to) {
  const apiKey = geminiApiKey();
  if (!apiKey) return '';
  const model = String(process.env.GEMINI_MODEL || 'gemini-2.0-flash').trim() || 'gemini-2.0-flash';
  const targetName = LANGUAGE_NAMES[to] || to;
  const url = `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await net.fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        role: 'user',
        parts: [{ text: `Translate the following chat message into natural ${targetName}. Return only the translation.\n\n${text}` }],
      }],
      generationConfig: { temperature: 0.2 },
    }),
  });
  if (!response.ok) return '';
  const data = await response.json().catch(() => null);
  const parts = data && data.candidates && data.candidates[0]
    && data.candidates[0].content && data.candidates[0].content.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map((part) => (part && typeof part.text === 'string' ? part.text : '')).join('').trim();
}

function azureApiKey() {
  return String(process.env.AZURE_TRANSLATOR_KEY || process.env.AZURE_TRANSLATOR_SUBSCRIPTION_KEY || '').trim();
}

async function azureTranslate(text, from, to) {
  const apiKey = azureApiKey();
  if (!apiKey) return '';
  const region = String(process.env.AZURE_TRANSLATOR_REGION || 'global').trim() || 'global';
  const source = from && from !== 'auto' ? providerLangCode(from) : '';
  const url = `${AZURE_TRANSLATOR_ENDPOINT}/translate?api-version=3.0&to=${encodeURIComponent(providerLangCode(to))}`
    + (source ? `&from=${encodeURIComponent(source)}` : '');
  const response = await net.fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'Ocp-Apim-Subscription-Key': apiKey,
      'Ocp-Apim-Subscription-Region': region,
    },
    body: JSON.stringify([{ Text: text }]),
  });
  if (!response.ok) return '';
  const data = await response.json().catch(() => null);
  const translation = data && data[0] && data[0].translations && data[0].translations[0];
  return translation && typeof translation.text === 'string' ? translation.text.trim() : '';
}

async function mymemoryTranslate(text, from, to) {
  // MyMemory does not reliably support Burmese. It can silently return a
  // different language, which is worse than no fallback at all.
  if (from === 'my' || to === 'my') {
    if (isDev()) console.error('[translator] mymemory skipped: Burmese is not reliably supported');
    return '';
  }
  if (text.length > 500) {
    if (isDev()) console.error('[translator] mymemory skipped: text exceeds 500 chars');
    return '';
  }

  const source = from && from !== 'auto' ? from : 'en';
  const langPair = encodeURIComponent(providerLangCode(source)) + '|' + encodeURIComponent(providerLangCode(to));
  const url = MYMEMORY_BASE + '?q=' + encodeURIComponent(text) + '&langpair=' + langPair;
  const data = await fetchJson(url, 'mymemory');
  if (!data || Number(data.responseStatus) !== 200 || !data.responseData) return '';
  return String(data.responseData.translatedText || '').trim();
}

async function runGoogleRoutes(text, sourceLang, targetLang) {
  const routes = [
    ['google-gtx', () => googleTranslate(text, targetLang)],
    ['lingva', () => lingvaTranslate(text, sourceLang, targetLang)],
    ['mymemory', () => mymemoryTranslate(text, sourceLang, targetLang)],
  ];

  // Optional plug-and-play providers. They are simply absent from the chain
  // while their keys are unset, so no failing request is ever attempted.
  if (geminiApiKey()) routes.push(['gemini', () => geminiTranslate(text, targetLang)]);
  if (azureApiKey()) routes.push(['azure', () => azureTranslate(text, sourceLang, targetLang)]);

  const errors = [];
  for (const [name, run] of routes) {
    try {
      const out = await run();
      if (out) return { text: out, name };
      errors.push(`${name}: empty`);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      errors.push(`${name}: ${message}`);
    }
  }
  return { text: '', name: '', errors };
}

/* ---- AI prompt + personal OpenAI-compatible engine ---- */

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

function cleanAiOutput(value) {
  let out = String(value || '').trim();
  if (out.startsWith('```')) {
    out = out.replace(/^```[^\n]*\n?/, '').replace(/```$/, '').trim();
  }
  const quotePairs = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']];
  for (const [open, close] of quotePairs) {
    if (out.length >= 2 && out.startsWith(open) && out.endsWith(close)) {
      out = out.slice(open.length, out.length - close.length).trim();
      break;
    }
  }
  return out;
}

async function callByokTranslator({ text, targetLang, tone, context }, settings) {
  const apiKey = readByokSecret();
  if (!apiKey) {
    const error = new Error('Personal AI key is not configured');
    error.code = 'BYOK_KEY_MISSING';
    throw error;
  }

  const baseUrl = validateByokBaseUrl(settings.byokBaseUrl || DEFAULT_BYOK_BASE_URL);
  const response = await net.fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(CLOUD_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: settings.byokModel,
      temperature: 0.25,
      messages: [
        { role: 'system', content: buildSystemPrompt(targetLang, tone, context) },
        { role: 'user', content: text },
      ],
    }),
  });

  if (!response.ok) {
    const error = new Error(`Personal AI translator responded with ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json().catch(() => null);
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : '';
  const out = cleanAiOutput(content);
  if (!out) {
    const error = new Error('Personal AI translator returned an invalid response');
    error.code = 'BYOK_INVALID_RESPONSE';
    throw error;
  }
  return out;
}

/* ---- Cloud proxy engine ---- */

async function callCloudTranslator({ text, targetLang, sourceLang, tone, context }) {
  if (!apiClientRef || typeof apiClientRef.translate !== 'function') {
    const error = new Error('MultiX cloud translator is unavailable');
    error.code = 'CLOUD_UNAVAILABLE';
    throw error;
  }

  const data = await apiClientRef.translate({
    text,
    targetLang,
    sourceLang,
    tone,
    context,
  });

  const translatedText = data && (data.translatedText || data.text);
  if (!translatedText || typeof translatedText !== 'string') {
    const error = new Error('MultiX cloud translator returned an empty response');
    error.code = 'CLOUD_INVALID_RESPONSE';
    throw error;
  }

  return {
    translatedText: translatedText.trim(),
    engine: data.engine || 'ai',
    cached: Boolean(data.cached),
    quota: data.quota || null,
  };
}

async function getCloudStatus() {
  if (!apiClientRef || typeof apiClientRef.translateStatus !== 'function') {
    const error = new Error('MultiX cloud translator is unavailable');
    error.code = 'CLOUD_UNAVAILABLE';
    throw error;
  }
  const data = await apiClientRef.translateStatus();
  return {
    mode: data && data.mode === 'ai' ? 'ai' : 'google',
    modelLabel: data && data.modelLabel ? String(data.modelLabel) : 'Google Translate',
    fallbackEnabled: Boolean(data && data.fallbackEnabled),
    planEligible: data ? Boolean(data.planEligible) : false,
    quota: data && data.quota ? {
      used: Number(data.quota.used) || 0,
      limit: Number(data.quota.limit) || 0,
      remaining: Number(data.quota.remaining) || 0,
      resetsAt: data.quota.resetsAt || null,
    } : null,
  };
}

/**
 * Translate text with the active engine and return full metadata.
 * Route: cloud -> local Google fallback, standard -> local Google,
 * byok -> personal AI -> local Google fallback.
 */
async function translateDetailed(params = {}) {
  const text = params.text;
  if (typeof text !== 'string') {
    throw new TypeError('translateDetailed: text must be a string');
  }
  const input = text.trim();
  if (!input) {
    return { translatedText: '', engine: 'noop', cached: false, quota: null, targetLang: 'en', sourceLang: 'auto' };
  }

  const settings = getTranslatorSettings();
  const mode = normalizeMode(params.mode || settings.mode);
  const tone = normalizeTone(params.tone || settings.tone);
  const targetLang = normalizeLangCode(params.targetLang || params.to, 'en');
  const sourceLang = normalizeSourceLang(params.sourceLang || params.from);
  const context = normalizeContext(params.context);
  const key = cacheKey(mode, tone, targetLang, input);

  const cached = cacheGet(key);
  if (cached != null) {
    return { ...cached, cached: true, targetLang, sourceLang };
  }

  let attemptedRemote = false;

  if (mode === 'cloud') {
    attemptedRemote = true;
    try {
      const result = await callCloudTranslator({ text: input, targetLang, sourceLang, tone, context });
      const payload = {
        translatedText: result.translatedText,
        engine: result.engine,
        quota: result.quota,
      };
      cacheSet(key, payload);
      if (isDev()) {
        console.log(`[translator] cloud translated (${input.length} chars, ${sourceLang}->${targetLang}) engine=${payload.engine}`);
      }
      return { ...payload, cached: result.cached, targetLang, sourceLang };
    } catch (err) {
      if (isDev()) {
        console.warn('[translator] cloud failed, falling back to local Google:', err && err.message ? err.message : err);
      }
    }
  } else if (mode === 'byok') {
    attemptedRemote = true;
    try {
      const out = await callByokTranslator({ text: input, targetLang, tone, context }, settings);
      const payload = { translatedText: out, engine: 'ai', quota: null };
      cacheSet(key, payload);
      return { ...payload, cached: false, targetLang, sourceLang };
    } catch (err) {
      if (isDev()) {
        console.warn('[translator] personal AI failed, falling back to local Google:', err && err.message ? err.message : err);
      }
    }
  }

  const startedAt = Date.now();
  const google = await runGoogleRoutes(input, sourceLang, targetLang);
  if (google.text) {
    const payload = {
      translatedText: google.text,
      engine: attemptedRemote ? 'google-fallback' : 'google',
      quota: null,
    };
    cacheSet(key, payload);
    if (isDev()) {
      console.log(
        `[translator] translated (${input.length} chars, ${sourceLang}->${targetLang}) via ${google.name} in ${Date.now() - startedAt}ms`
      );
    }
    return { ...payload, cached: false, targetLang, sourceLang };
  }

  const message = `All translation routes failed for ${sourceLang}->${targetLang} (${(google.errors || []).join('; ')})`;
  console.error('[translator] error:', message);
  const error = new Error(message);
  error.code = 'TRANSLATION_FAILED';
  throw error;
}

/**
 * Backwards-compatible string helper used by older callers.
 */
async function translateText(from, to, text, options = {}) {
  const result = await translateDetailed({
    ...options,
    text,
    sourceLang: from,
    targetLang: to,
  });
  return result.translatedText;
}

/**
 * Translate Myanmar text to English (legacy convenience route).
 */
async function translateTextToEnglish(myanmarText) {
  if (!myanmarText) return '';
  const input = String(myanmarText).trim();
  if (!input) return '';
  return translateText('my', 'en', input);
}

module.exports = {
  configure,
  translateDetailed,
  translateText,
  translateTextToEnglish,
  getTranslatorSettings,
  setTranslatorSettings,
  getCloudStatus,
  clearCache,
  normalizeLangCode,
  normalizeSourceLang,
  normalizeMode,
  normalizeTone,
  providerLangCode,
  validateByokBaseUrl,
};
