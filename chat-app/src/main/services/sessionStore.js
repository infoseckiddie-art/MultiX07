/* =============================================================
   main/services/sessionStore.js
   Encrypted desktop JWT + cached user + persisted deviceId.

   Sensitive values (tokens, user, license, secure prefs) are encrypted with
   Electron safeStorage. If OS secure storage is unavailable, the values are
   kept in memory for the current session only and never written to disk in
   plaintext. A persisted machine UUID is used as the desktop device identity.
============================================================ */

const { safeStorage } = require('electron');
const Store = require('electron-store');
const { machineIdSync } = require('node-machine-id');

const store = new Store({ name: 'multix-prefs' });

const TOKENS_KEY = 'multix.tokens';
const USER_KEY = 'multix.user';
const DEVICE_KEY = 'multix.deviceId';
const LICENSE_KEY = 'multix.license';
const PREFS_PREFIX = 'pref:';

// Fallback for the current process when safeStorage is unavailable. Nothing
// in here is ever persisted, so secrets cannot end up in plaintext on disk.
const memorySecure = new Map();

let warnedNoEncryption = false;

function isEncryptionAvailable() {
  try {
    return Boolean(safeStorage.isEncryptionAvailable());
  } catch {
    return false;
  }
}

function warnNoEncryption() {
  if (warnedNoEncryption) return;
  warnedNoEncryption = true;
  console.error(
    '[sessionStore] SECURITY WARNING: OS secure storage (safeStorage) is unavailable. '
    + 'Sensitive desktop session data will NOT be written to disk; it is kept in memory '
    + 'for this session only.'
  );
}

// Returns the encrypted base64 payload, '' for empty input, or null when
// encryption is unavailable/failed (callers must never persist null).
function encrypt(value) {
  if (!value) return '';
  if (!isEncryptionAvailable()) return null;
  try {
    return safeStorage.encryptString(String(value)).toString('base64');
  } catch (err) {
    console.error('[sessionStore] encrypt failed:', err && err.message);
    return null;
  }
}

// Returns the decrypted string, '' for empty input, or null when the value
// cannot be decrypted (including legacy plaintext and missing keyrings).
function decrypt(value) {
  if (!value) return '';
  if (!isEncryptionAvailable()) return null;
  try {
    return safeStorage.decryptString(Buffer.from(String(value), 'base64'));
  } catch {
    return null;
  }
}

function looksLikeJwt(value) {
  return typeof value === 'string' && value.split('.').length === 3 && value.length > 20;
}

function getTokens() {
  if (memorySecure.has(TOKENS_KEY)) return memorySecure.get(TOKENS_KEY);
  const raw = store.get(TOKENS_KEY);
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    let accessToken = decrypt(parsed.accessToken || '');
    let refreshToken = decrypt(parsed.refreshToken || '') || '';

    // One-time migration of legacy plaintext tokens: re-store encrypted (or
    // in memory only when encryption is unavailable).
    if (!accessToken && looksLikeJwt(parsed.accessToken)) {
      accessToken = parsed.accessToken;
      refreshToken = looksLikeJwt(parsed.refreshToken) ? parsed.refreshToken : '';
      const migrated = { accessToken, refreshToken, expiresAt: parsed.expiresAt || null };
      setTokens(migrated);
      return migrated;
    }

    if (!accessToken) {
      store.delete(TOKENS_KEY);
      return null;
    }
    return {
      accessToken,
      refreshToken,
      expiresAt: parsed.expiresAt || null,
    };
  } catch {
    store.delete(TOKENS_KEY);
    return null;
  }
}

function setTokens(tokens) {
  const value = {
    accessToken: tokens.accessToken || '',
    refreshToken: tokens.refreshToken || '',
    expiresAt: tokens.expiresAt || null,
  };

  const accessToken = encrypt(value.accessToken);
  const refreshToken = encrypt(value.refreshToken);
  if (accessToken === null || refreshToken === null) {
    warnNoEncryption();
    memorySecure.set(TOKENS_KEY, value);
    try { store.delete(TOKENS_KEY); } catch { /* ignore */ }
    return;
  }

  memorySecure.delete(TOKENS_KEY);
  store.set(TOKENS_KEY, {
    accessToken,
    refreshToken,
    expiresAt: value.expiresAt,
  });
}

function clearTokens() {
  memorySecure.delete(TOKENS_KEY);
  store.delete(TOKENS_KEY);
}

const USER_SENSITIVE_FIELDS = ['inviteCode', 'invite_code'];

function sanitizeUser(user) {
  if (!user || typeof user !== 'object' || Array.isArray(user)) return null;
  const copy = { ...user };
  for (const field of USER_SENSITIVE_FIELDS) delete copy[field];
  return copy;
}

function getUser() {
  if (memorySecure.has(USER_KEY)) return memorySecure.get(USER_KEY);
  const raw = store.get(USER_KEY);
  if (!raw) return null;

  // Migrate legacy plaintext user objects, stripping sensitive fields.
  if (typeof raw === 'object') {
    const sanitized = sanitizeUser(raw);
    if (!sanitized) {
      store.delete(USER_KEY);
      return null;
    }
    setUser(sanitized);
    return sanitized;
  }

  const decrypted = decrypt(raw);
  if (!decrypted) {
    store.delete(USER_KEY);
    return null;
  }
  try {
    return sanitizeUser(JSON.parse(decrypted));
  } catch {
    store.delete(USER_KEY);
    return null;
  }
}

function setUser(user) {
  const sanitized = sanitizeUser(user);
  if (!sanitized) {
    clearUser();
    return;
  }

  const encrypted = encrypt(JSON.stringify(sanitized));
  if (encrypted === null) {
    warnNoEncryption();
    memorySecure.set(USER_KEY, sanitized);
    try { store.delete(USER_KEY); } catch { /* ignore */ }
    return;
  }

  memorySecure.delete(USER_KEY);
  store.set(USER_KEY, encrypted);
}

function clearUser() {
  memorySecure.delete(USER_KEY);
  store.delete(USER_KEY);
}

function getLicense() {
  if (memorySecure.has(LICENSE_KEY)) return memorySecure.get(LICENSE_KEY);
  const raw = store.get(LICENSE_KEY);
  if (!raw) return null;

  // Migrate legacy plaintext license objects.
  if (typeof raw === 'object') {
    setLicense(raw);
    return raw;
  }

  const decrypted = decrypt(raw);
  if (!decrypted) {
    store.delete(LICENSE_KEY);
    return null;
  }
  try {
    return JSON.parse(decrypted);
  } catch {
    store.delete(LICENSE_KEY);
    return null;
  }
}

function setLicense(license) {
  if (!license) {
    clearLicense();
    return;
  }
  const encrypted = encrypt(JSON.stringify(license));
  if (encrypted === null) {
    warnNoEncryption();
    memorySecure.set(LICENSE_KEY, license);
    try { store.delete(LICENSE_KEY); } catch { /* ignore */ }
    return;
  }
  memorySecure.delete(LICENSE_KEY);
  store.set(LICENSE_KEY, encrypted);
}

function clearLicense() {
  memorySecure.delete(LICENSE_KEY);
  store.delete(LICENSE_KEY);
}

function getDeviceId() {
  let id = store.get(DEVICE_KEY);
  if (!id) {
    try {
      id = machineIdSync({ original: true }) || '';
    } catch (err) {
      console.warn('[sessionStore] machineIdSync failed, using persisted UUID:', err && err.message);
      id = '';
    }
    if (!id) {
      id = require('node:crypto').randomUUID();
    }
    store.set(DEVICE_KEY, id);
  }
  return id;
}

function getPref(key, fallback) {
  return store.get(`${PREFS_PREFIX}${key}`, fallback);
}

function setPref(key, value) {
  store.set(`${PREFS_PREFIX}${key}`, value);
}

function deletePref(key) {
  store.delete(`${PREFS_PREFIX}${key}`);
}

/* ---- encrypted (safeStorage) prefs for secrets like key profiles ---- */

function getSecurePref(key, fallback) {
  const storeKey = `${PREFS_PREFIX}${key}`;
  if (memorySecure.has(storeKey)) return memorySecure.get(storeKey);
  const raw = store.get(storeKey);
  if (raw == null || raw === '') return fallback;
  const decrypted = decrypt(raw);
  if (!decrypted) {
    // Legacy plaintext JSON from older builds: migrate it without ever
    // leaving it on disk in plaintext.
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        setSecurePref(key, parsed);
        return parsed;
      } catch { /* not legacy JSON */ }
    }
    store.delete(storeKey);
    return fallback;
  }
  try {
    return JSON.parse(decrypted);
  } catch {
    return fallback;
  }
}

function setSecurePref(key, value) {
  const storeKey = `${PREFS_PREFIX}${key}`;
  const encrypted = encrypt(JSON.stringify(value));
  if (encrypted === null) {
    warnNoEncryption();
    memorySecure.set(storeKey, value);
    try { store.delete(storeKey); } catch { /* ignore */ }
    return;
  }
  memorySecure.delete(storeKey);
  store.set(storeKey, encrypted);
}

function deleteSecurePref(key) {
  const storeKey = `${PREFS_PREFIX}${key}`;
  memorySecure.delete(storeKey);
  store.delete(storeKey);
}

module.exports = {
  isEncryptionAvailable,
  sanitizeUser,
  getTokens,
  setTokens,
  clearTokens,
  getUser,
  setUser,
  clearUser,
  getLicense,
  setLicense,
  clearLicense,
  getDeviceId,
  getPref,
  setPref,
  deletePref,
  getSecurePref,
  setSecurePref,
  deleteSecurePref,
};
