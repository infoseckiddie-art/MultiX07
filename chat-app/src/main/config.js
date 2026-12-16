/* =============================================================
   main/config.js
   MultiX desktop configuration (single source of truth).
============================================================= */

const { app } = require('electron');
const { normalizeBaseUrl, requireSecureHttpUrl } = require('./urlSecurity');

// Always report the version Electron actually loaded (package.json / asar)
// so update checks cannot drift from the installed build.
const APP_VERSION = (() => {
  try {
    return app.getVersion() || '2.0.1';
  } catch {
    return '2.0.1';
  }
})();

// Packaged builds are production. If this module is evaluated before Electron
// has populated app metadata, fall back to NODE_ENV so dev tooling still works.
function isPackagedApp() {
  try {
    if (app && typeof app.isPackaged === 'boolean') return app.isPackaged;
  } catch {
    // Ignore and use the environment fallback below.
  }
  return process.env.NODE_ENV !== 'development';
}

const IS_PACKAGED = isPackagedApp();

// Explicit packaged development builds. `MULTIX_BUILD_MODE=development` is
// injected at compile time by electron.vite.config.mjs so a `.deb` can target
// the local multix-mern backend without masquerading as a production release.
const BUILD_MODE = String(import.meta.env?.MULTIX_BUILD_MODE || '').trim().toLowerCase();
const IS_DEV_BUILD = BUILD_MODE === 'development';

// Base URLs. The MultiX web backend exposes /api/v1, including the
// desktop invitation-code endpoints. Override via env when proxying.
const DEFAULT_PROD_API_URL = 'https://multix07.com/api/v1';
const DEFAULT_DEV_API_URL = 'http://localhost:5000/api/v1';
const BUILD_TIME_DEV_API_URL = normalizeBaseUrl(import.meta.env?.MULTIX_DEV_API_BASE_URL);
const RESOLVED_DEV_API_URL = BUILD_TIME_DEV_API_URL || DEFAULT_DEV_API_URL;
// A normal packaged build always stays on production. Only an explicit
// development build may bake in the local backend default.
const DEFAULT_API_BASE_URL = IS_DEV_BUILD
  ? RESOLVED_DEV_API_URL
  : (IS_PACKAGED ? DEFAULT_PROD_API_URL : DEFAULT_DEV_API_URL);

// Resolution priority:
//   1. Runtime env `MULTIX_API_URL` (preferred)
//   2. Runtime env `API_BASE_URL` (compatibility alias for local test builds)
//   3. Build-time Vite env `MAIN_VITE_API_URL` (injected via electron-vite)
//   4. Environment-aware default (local dev vs production HTTPS)
// Runtime env still wins so CI and operators can override an installed build.
const BUILD_TIME_API_URL = normalizeBaseUrl(import.meta.env?.MAIN_VITE_API_URL);

const API_BASE_URL = requireSecureHttpUrl(
  process.env.MULTIX_API_URL || process.env.API_BASE_URL || BUILD_TIME_API_URL || DEFAULT_API_BASE_URL,
  'MULTIX_API_URL'
);

const MODE = IS_DEV_BUILD ? 'development' : (IS_PACKAGED ? 'production' : 'development');
console.log(`[MultiX config] mode=${MODE} API_BASE_URL=${API_BASE_URL}`);

const ADS_BASE_URL = process.env.MULTIX_ADS_URL
  ? requireSecureHttpUrl(process.env.MULTIX_ADS_URL, 'MULTIX_ADS_URL')
  : API_BASE_URL;
const UPDATE_BASE_URL = process.env.MULTIX_UPDATE_URL
  ? requireSecureHttpUrl(process.env.MULTIX_UPDATE_URL, 'MULTIX_UPDATE_URL')
  : API_BASE_URL;

// Endpoints (relative to each base).
const ENDPOINTS = {
  desktopActivate: '/desktop/activate',
  desktopMe: '/desktop/me',
  desktopLogout: '/desktop/logout',
  desktopAccounts: '/desktop/accounts',
  adsActive: '/ads/active',
  updatesCheck: (platform, currentVersion) =>
    `/releases/check?platform=${encodeURIComponent(platform)}&currentVersion=${encodeURIComponent(currentVersion || '')}`,
};

// OS-aware User-Agent strings for webview sessions.
const USER_AGENTS = {
  win32:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  darwin:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  linux:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
};

function userAgentForPlatform() {
  return USER_AGENTS[process.platform] || USER_AGENTS.linux;
}

function platformKey(os) {
  switch (os) {
    case 'win32':
      return 'windows';
    case 'darwin':
      return 'macos';
    case 'linux':
      return 'linux';
    default:
      return 'windows';
  }
}

// The 8 isolated platforms.
const PLATFORMS = {
  telegram: {
    id: 'telegram',
    label: 'Telegram',
    url: 'https://web.telegram.org/k/',
    icon: 'Send',
    proxy: false,
    retry: false,
    translatable: true,
  },
  whatsapp: {
    id: 'whatsapp',
    label: 'WhatsApp',
    url: 'https://web.whatsapp.com',
    icon: 'MessageCircle',
    proxy: true,
    retry: true,
    translatable: true,
  },
  gmail: {
    id: 'gmail',
    label: 'Gmail',
    url: 'https://mail.google.com',
    icon: 'Mail',
    proxy: false,
    retry: false,
    translatable: false,
  },
  facebook: {
    id: 'facebook',
    label: 'Facebook',
    url: 'https://www.facebook.com',
    icon: 'Facebook',
    proxy: true,
    retry: true,
    translatable: false,
  },
  messenger: {
    id: 'messenger',
    label: 'Messenger',
    url: 'https://www.messenger.com',
    icon: 'MessagesSquare',
    proxy: true,
    retry: true,
    translatable: false,
  },
  instagram: {
    id: 'instagram',
    label: 'Instagram',
    url: 'https://www.instagram.com',
    icon: 'Instagram',
    proxy: true,
    retry: true,
    translatable: false,
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok',
    url: 'https://www.tiktok.com',
    icon: 'Music2',
    proxy: false,
    retry: true,
    translatable: false,
  },
  discord: {
    id: 'discord',
    label: 'Discord',
    url: 'https://discord.com/app',
    icon: 'Gamepad2',
    proxy: false,
    retry: true,
    translatable: false,
  },
};

// Platforms routed through the local Tor SOCKS5 proxy.
const PROXY_PLATFORMS = Object.values(PLATFORMS)
  .filter((p) => p.proxy)
  .map((p) => p.id);

// Platforms known to flake on first load and worth retrying.
const RETRY_PLATFORMS = Object.values(PLATFORMS)
  .filter((p) => p.retry)
  .map((p) => p.id);

// Platforms with a live translator engine.
const TRANSLATABLE_PLATFORMS = Object.values(PLATFORMS)
  .filter((p) => p.translatable)
  .map((p) => p.id);

// Timing constants (ms).
const ACCOUNT_LOAD_STAGGER_MS = 700;
const SUBSCRIPTION_POLL_MS = 60000;
const ADS_POLL_MS = 30000;

// Default zoom factor applied to every webview.
const ZOOM_FACTOR = 0.75;

// Tor SOCKS5 endpoint (dedicated app port; 9050 is left to system Tor).
const TOR_SOCKS = 'socks5://127.0.0.1:9150';

// MultiX VPN local SOCKS5 proxy endpoint (proxy mode only, loopback).
const WARP_PROXY_HOST = '127.0.0.1';
const WARP_PROXY_PORT = (() => {
  const raw = Number(process.env.MULTIX_WARP_PORT);
  return Number.isInteger(raw) && raw >= 1 && raw <= 65535 ? raw : 40000;
})();

// White-labeled MultiX VPN engine release base URL. Internal only and must
// never be surfaced to the renderer. Override via env or edit this default.
const MULTIX_VPN_ENGINE_BASE_URL = (
  process.env.MULTIX_VPN_ENGINE_BASE_URL
  || 'https://github.com/pufferffish/wireproxy/releases/latest/download'
).replace(/\/+$/, '');

// Outgoing / incoming translator languages.
const OUTGOING_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ru', label: 'Russian' },
  { code: 'my', label: 'Myanmar' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'th', label: 'Thai' },
  { code: 'vi', label: 'Vietnamese' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'es', label: 'Spanish' },
  { code: 'ar', label: 'Arabic' },
  { code: 'bn', label: 'Bengali' },
  { code: 'hi', label: 'Hindi' },
];

const INCOMING_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'ru', label: 'Russian' },
  { code: 'my', label: 'Myanmar' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'th', label: 'Thai' },
  { code: 'vi', label: 'Vietnamese' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'es', label: 'Spanish' },
  { code: 'ar', label: 'Arabic' },
  { code: 'bn', label: 'Bengali' },
  { code: 'hi', label: 'Hindi' },
];

function partitionName(userKey, accountId) {
  return `persist:user_${userKey}_${accountId}`;
}

function partitionFromAccountId(accountId) {
  return `persist:${accountId}`;
}

module.exports = {
  APP_VERSION,
  API_BASE_URL,
  ADS_BASE_URL,
  UPDATE_BASE_URL,
  ENDPOINTS,
  USER_AGENTS,
  userAgentForPlatform,
  platformKey,
  PLATFORMS,
  PROXY_PLATFORMS,
  RETRY_PLATFORMS,
  TRANSLATABLE_PLATFORMS,
  ACCOUNT_LOAD_STAGGER_MS,
  SUBSCRIPTION_POLL_MS,
  ADS_POLL_MS,
  ZOOM_FACTOR,
  TOR_SOCKS,
  WARP_PROXY_HOST,
  WARP_PROXY_PORT,
  MULTIX_VPN_ENGINE_BASE_URL,
  WARP_ENGINE_BASE_URL: MULTIX_VPN_ENGINE_BASE_URL,
  OUTGOING_LANGUAGES,
  INCOMING_LANGUAGES,
  partitionName,
  partitionFromAccountId,
  isTranslatablePlatform: (platform) => TRANSLATABLE_PLATFORMS.includes(platform),
  isProxyPlatform: (platform) => PROXY_PLATFORMS.includes(platform),
  isRetryPlatform: (platform) => RETRY_PLATFORMS.includes(platform),
};
