/* =============================================================
   main/ipc/translateIpc.js
   Main-process translation + translator settings.

   Canonical payload for `translate:text`:
     { text, targetLang, sourceLang?, tone?, context?, mode? }
   The legacy { from, to, text } shape is still accepted so older
   callers keep working, but everything is normalized in the service.
============================================================= */

const { z } = require('zod');

const ContextItem = z.object({
  role: z.enum(['me', 'them']).optional().default('them'),
  text: z.string().trim().min(1).max(240),
});

const TranslateBody = z.object({
  text: z.string(),
  targetLang: z.string().trim().min(1).max(20).optional(),
  sourceLang: z.string().trim().min(1).max(20).optional(),
  from: z.string().trim().min(1).max(20).optional(),
  to: z.string().trim().min(1).max(20).optional(),
  tone: z.enum(['auto', 'business', 'casual']).optional(),
  mode: z.enum(['cloud', 'standard', 'byok']).optional(),
  context: z.array(ContextItem).max(4).optional(),
});

const ToEnglishBody = z.object({
  text: z.string(),
});

const SettingsBody = z.object({
  mode: z.enum(['cloud', 'standard', 'byok']).optional(),
  tone: z.enum(['auto', 'business', 'casual']).optional(),
  byokBaseUrl: z.string().trim().max(500).optional(),
  byokModel: z.string().trim().max(160).optional(),
  apiKey: z.string().max(500).optional(),
  clearApiKey: z.boolean().optional(),
});

const TestBody = z.object({
  text: z.string().trim().min(1).max(1000).optional(),
  targetLang: z.string().trim().min(1).max(20).optional(),
  sourceLang: z.string().trim().min(1).max(20).optional(),
  tone: z.enum(['auto', 'business', 'casual']).optional(),
  mode: z.enum(['cloud', 'standard', 'byok']).optional(),
});

const SAMPLE_BURMESE = 'နေကောင်းလားဗျ၊ ဒီနေ့ အလုပ်တွေ အဆင်ပြေရဲ့လား';

function register(ipcMain, wrap, { apiClient, sessionStore }) {
  const channels = [];
  const {
    configure,
    translateDetailed,
    translateTextToEnglish,
    getTranslatorSettings,
    setTranslatorSettings,
    getCloudStatus,
  } = require('../services/translator');

  configure({ apiClient, sessionStore });

  ipcMain.handle(
    'translate:text',
    wrap(async (raw = {}) => {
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
    })
  );
  channels.push('translate:text');

  ipcMain.handle(
    'translate:text-to-english',
    wrap(async (raw = {}) => {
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
    })
  );
  channels.push('translate:text-to-english');

  ipcMain.handle(
    'translate:settings:get',
    wrap(async () => ({ success: true, data: { settings: getTranslatorSettings() } }))
  );
  channels.push('translate:settings:get');

  ipcMain.handle(
    'translate:settings:set',
    wrap(async (raw = {}) => {
      const parsed = SettingsBody.parse(raw);
      const settings = setTranslatorSettings(parsed);
      return { success: true, data: { settings } };
    })
  );
  channels.push('translate:settings:set');

  ipcMain.handle(
    'translate:status',
    wrap(async () => {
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
    })
  );
  channels.push('translate:status');

  ipcMain.handle(
    'translate:test',
    wrap(async (raw = {}) => {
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
    })
  );
  channels.push('translate:test');

  return { channels };
}

module.exports = { register };
