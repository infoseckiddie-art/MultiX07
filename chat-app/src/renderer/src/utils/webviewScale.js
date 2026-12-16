export const MIN_WEBVIEW_SCALE = 0.75;
export const MAX_WEBVIEW_SCALE = 1.5;
export const WEBVIEW_SCALE_STEP = 0.05;
export const DEFAULT_WEBVIEW_SCALE = 1;

const SCALE_KEY_PREFIX = 'multix.webviewScale.';

export function clampWebviewScale(value, fallback = DEFAULT_WEBVIEW_SCALE) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const clamped = Math.min(MAX_WEBVIEW_SCALE, Math.max(MIN_WEBVIEW_SCALE, parsed));
  return Math.round(clamped * 100) / 100;
}

export function readWebviewScale(accountId) {
  if (!accountId) return DEFAULT_WEBVIEW_SCALE;
  try {
    return clampWebviewScale(localStorage.getItem(`${SCALE_KEY_PREFIX}${accountId}`));
  } catch {
    return DEFAULT_WEBVIEW_SCALE;
  }
}

export function writeWebviewScale(accountId, scale) {
  const value = clampWebviewScale(scale);
  if (!accountId) return value;
  try {
    localStorage.setItem(`${SCALE_KEY_PREFIX}${accountId}`, String(value));
  } catch {
    // Preferences are best-effort; the active view still uses the value.
  }
  return value;
}

export function clearWebviewScale(accountId) {
  if (!accountId) return;
  try {
    localStorage.removeItem(`${SCALE_KEY_PREFIX}${accountId}`);
  } catch {
    // Best-effort cleanup.
  }
}

export function webviewScalePercent(scale) {
  return Math.round(clampWebviewScale(scale) * 100);
}
