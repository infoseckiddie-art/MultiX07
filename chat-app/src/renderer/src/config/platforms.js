/* =============================================================
   renderer/config/platforms.js
   The 8 isolated platforms.
============================================================= */

export const PLATFORMS = {
  telegram: { id: 'telegram', label: 'Telegram', url: 'https://web.telegram.org/k/', proxy: false, retry: false, translatable: true, color: '#229ED9' },
  whatsapp: { id: 'whatsapp', label: 'WhatsApp', url: 'https://web.whatsapp.com', proxy: true, retry: true, translatable: true, color: '#25D366' },
  gmail: { id: 'gmail', label: 'Gmail', url: 'https://mail.google.com', proxy: false, retry: false, translatable: false, color: '#EA4335' },
  facebook: { id: 'facebook', label: 'Facebook', url: 'https://www.facebook.com', proxy: true, retry: true, translatable: false, color: '#1877F2' },
  messenger: { id: 'messenger', label: 'Messenger', url: 'https://www.messenger.com', proxy: true, retry: true, translatable: false, color: '#0084FF' },
  instagram: { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com', proxy: true, retry: true, translatable: false, color: '#E1306C' },
  tiktok: { id: 'tiktok', label: 'TikTok', url: 'https://www.tiktok.com', proxy: false, retry: true, translatable: false, color: '#FE2C55' },
  discord: { id: 'discord', label: 'Discord', url: 'https://discord.com/app', proxy: false, retry: true, translatable: false, color: '#5865F2' },
};

export const PROXY_PLATFORMS = Object.values(PLATFORMS).filter((p) => p.proxy).map((p) => p.id);
export const RETRY_PLATFORMS = Object.values(PLATFORMS).filter((p) => p.retry).map((p) => p.id);
export const TRANSLATABLE_PLATFORMS = Object.values(PLATFORMS).filter((p) => p.translatable).map((p) => p.id);

export function isProxyPlatform(platform) { return PROXY_PLATFORMS.includes(platform); }
export function isRetryPlatform(platform) { return RETRY_PLATFORMS.includes(platform); }
export function isTranslatablePlatform(platform) { return TRANSLATABLE_PLATFORMS.includes(platform); }
export function platformUrl(platform) { return PLATFORMS[platform]?.url || ''; }

export const PLATFORM_IDS = Object.keys(PLATFORMS);

// Clean Chrome User-Agent for webviews. Strips Electron/app tokens so sites
// serve their normal web experience, while matching the current OS.
const FALLBACK_CHROME_UA = {
  win32: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  darwin: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
};

let cachedWebviewUserAgent = null;

export function webviewUserAgent() {
  if (cachedWebviewUserAgent) return cachedWebviewUserAgent;
  const raw = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  let ua = raw
    .replace(/\s?Electron\/[\d.]+/gi, '')
    .replace(/\s?(?:multix07|MultiX)\/[\d.]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!ua || !/Chrome\//.test(ua)) {
    const platform = typeof navigator !== 'undefined' ? String(navigator.platform || '') : '';
    const key = /Mac/i.test(platform) ? 'darwin' : /Win/i.test(platform) ? 'win32' : 'linux';
    ua = FALLBACK_CHROME_UA[key];
  }

  cachedWebviewUserAgent = ua;
  return ua;
}
