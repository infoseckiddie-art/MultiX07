/* =============================================================
   main/config.js
   MultiX desktop configuration (single source of truth).
============================================================= */

const { app } = require('electron');

const APP_VERSION = '2.0.0';

function isLocalhostHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

// Packaged builds must talk to the backend over HTTPS. Plain HTTP is only
// tolerated for local development against localhost.
function requireSecureBaseUrl(value, name) {
  const raw = String(value || '').trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (url.protocol === 'https:') return raw.replace(/\/+$/, '');
  if (url.protocol === 'http:' && !app.isPackaged && isLocalhostHost(url.hostname)) {
    return raw.replace(/\/+$/, '');
  }
  throw new Error(
    `${name} must use https://${app.isPackaged ? '' : ' (http://localhost is allowed only in development)'}`
  );
}

// Base URLs. The MultiX web backend exposes /api/v1, including the
// desktop invitation-code endpoints. Override via env when proxying.
const DEFAULT_API_BASE_URL = 'http://localhost:5000/api/v1';
const API_BASE_URL = requireSecureBaseUrl(
  process.env.MULTIX_API_URL || DEFAULT_API_BASE_URL,
  'MULTIX_API_URL'
);
const ADS_BASE_URL = process.env.MULTIX_ADS_URL
  ? requireSecureBaseUrl(process.env.MULTIX_ADS_URL, 'MULTIX_ADS_URL')
  : API_BASE_URL;
const UPDATE_BASE_URL = process.env.MULTIX_UPDATE_URL
  ? requireSecureBaseUrl(process.env.MULTIX_UPDATE_URL, 'MULTIX_UPDATE_URL')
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
  OUTGOING_LANGUAGES,
  INCOMING_LANGUAGES,
  partitionName,
  partitionFromAccountId,
  isTranslatablePlatform: (platform) => TRANSLATABLE_PLATFORMS.includes(platform),
  isProxyPlatform: (platform) => PROXY_PLATFORMS.includes(platform),
  isRetryPlatform: (platform) => RETRY_PLATFORMS.includes(platform),
};
