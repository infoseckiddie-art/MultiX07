/* =============================================================
   renderer/config/languages.js
   Translator languages (14 supported).
   - `code`        internal translation code (e.g. `vi` for Vietnamese)
   - `label`       full name
   - `nativeLabel` name in the language's own script
   - `short`       display code shown in the UI (`EN`, `MY`, `VN`, …)
   - `name`        `${label} (${short})` convenience
   Mirrors src/main/config.js.
============================================================= */

const RAW = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'my', label: 'Myanmar', nativeLabel: 'မြန်မာ' },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文' },
  { code: 'ru', label: 'Russian', nativeLabel: 'Русский' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語' },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어' },
  { code: 'th', label: 'Thai', nativeLabel: 'ไทย' },
  { code: 'vi', label: 'Vietnamese', nativeLabel: 'Tiếng Việt', short: 'VN' },
  { code: 'fr', label: 'French', nativeLabel: 'Français' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', short: 'ES' },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', short: 'AR' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা', short: 'BN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
];

export const SUPPORTED_LANGUAGES = RAW.map((language) => ({
  ...language,
  short: language.short || language.code.toUpperCase(),
  name: `${language.label} (${language.short || language.code.toUpperCase()})`,
}));

// 14 outgoing targets.
export const OUTGOING_LANGUAGES = SUPPORTED_LANGUAGES;

// Incoming targets offered in the dropdown (every supported language);
// kept list retained for consumers that only need Myanmar/English defaults.
export const INCOMING_LANGUAGES = SUPPORTED_LANGUAGES;
export const INCOMING_LANGUAGE_DEFAULTS = [
  { code: 'my', label: 'Myanmar', short: 'MY', name: 'Myanmar (MY)' },
  { code: 'en', label: 'English', short: 'EN', name: 'English (EN)' },
];

export const TRANSLATABLE_PLATFORMS = ['telegram', 'whatsapp'];

// Normalize display aliases to internal translation codes.
const CODE_ALIASES = { vn: 'vi', zh_cn: 'zh', zh_cn_hans: 'zh', cn: 'zh' };

export function normalizeLangCode(code, fallback = 'en') {
  const raw = String(code || '').trim().toLowerCase().replace('-', '_');
  const mapped = CODE_ALIASES[raw] || raw;
  return SUPPORTED_LANGUAGES.some((l) => l.code === mapped) ? mapped : fallback;
}
