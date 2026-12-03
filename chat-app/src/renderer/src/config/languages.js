/* =============================================================
   renderer/config/languages.js
   Translator languages (13 supported).
   - `code`     internal translation code (e.g. `vi` for Vietnamese)
   - `label`    full name
   - `short`    display code shown in the UI (`EN`, `MY`, `VN`, …)
   - `name`     `${label} (${short})` convenience
   Mirrors src/main/config.js.
============================================================= */

const RAW = [
  { code: 'en', label: 'English' },
  { code: 'my', label: 'Myanmar' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ru', label: 'Russian' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'th', label: 'Thai' },
  { code: 'vi', label: 'Vietnamese', short: 'VN' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'es', label: 'Spanish' },
  { code: 'ar', label: 'Arabic' },
  { code: 'hi', label: 'Hindi' },
];

export const SUPPORTED_LANGUAGES = RAW.map((language) => ({
  ...language,
  short: language.short || language.code.toUpperCase(),
  name: `${language.label} (${language.short || language.code.toUpperCase()})`,
}));

// 13 outgoing targets.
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
