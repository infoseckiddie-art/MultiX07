/* =============================================================
   main/services/sessionStore.js
   Encrypted desktop JWT + cached user + persisted deviceId.

   Tokens are encrypted with Electron safeStorage when available and kept in
   electron-store under app.getPath('userData'). A persisted machine UUID is
   used as the stable desktop device identity.
============================================================= */

const { safeStorage } = require('electron');
const Store = require('electron-store');
const { machineIdSync } = require('node-machine-id');

const store = new Store({ name: 'multix-prefs' });

const TOKENS_KEY = 'multix.tokens';
const USER_KEY = 'multix.user';
const DEVICE_KEY = 'multix.deviceId';
const LICENSE_KEY = 'multix.license';
const PREFS_PREFIX = 'pref:';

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
  console.warn(
    '[sessionStore] OS keyring encryption is unavailable; storing the desktop token without safeStorage encryption.'
  );
}

function encrypt(value) {
  if (!value) return '';
  if (!isEncryptionAvailable()) {
    warnNoEncryption();
    return value;
  }
  try {
    const buffer = safeStorage.encryptString(String(value));
    return buffer.toString('base64');
  } catch (err) {
    console.error('[sessionStore] encrypt failed:', err && err.message);
    return value;
  }
}

function decrypt(value) {
  if (!value) return '';
  if (!isEncryptionAvailable()) {
    warnNoEncryption();
    return value;
  }
  try {
    const buffer = Buffer.from(String(value), 'base64');
    return safeStorage.decryptString(buffer);
  } catch (err) {
    console.error('[sessionStore] decrypt failed:', err && err.message);
    return value;
  }
}

function getTokens() {
  const raw = store.get(TOKENS_KEY);
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const accessToken = decrypt(parsed.accessToken || '');
    if (!accessToken) return null;
    return {
      accessToken,
      refreshToken: decrypt(parsed.refreshToken || ''),
      expiresAt: parsed.expiresAt || null,
    };
  } catch {
    return null;
  }
}

function setTokens(tokens) {
  store.set(TOKENS_KEY, {
    accessToken: encrypt(tokens.accessToken || ''),
    refreshToken: encrypt(tokens.refreshToken || ''),
    expiresAt: tokens.expiresAt || null,
  });
}

function clearTokens() {
  store.delete(TOKENS_KEY);
}

function getUser() {
  return store.get(USER_KEY) || null;
}

function setUser(user) {
  if (!user) {
    store.delete(USER_KEY);
    return;
  }
  store.set(USER_KEY, user);
}

function clearUser() {
  store.delete(USER_KEY);
}

function getLicense() {
  return store.get(LICENSE_KEY) || null;
}

function setLicense(license) {
  if (!license) {
    store.delete(LICENSE_KEY);
    return;
  }
  store.set(LICENSE_KEY, license);
}

function clearLicense() {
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
  const raw = store.get(`${PREFS_PREFIX}${key}`);
  if (raw == null || raw === '') return fallback;
  const decrypted = decrypt(raw);
  if (!decrypted) return fallback;
  try {
    return JSON.parse(decrypted);
  } catch {
    return fallback;
  }
}

function setSecurePref(key, value) {
  const json = JSON.stringify(value);
  store.set(`${PREFS_PREFIX}${key}`, encrypt(json));
}

function deleteSecurePref(key) {
  store.delete(`${PREFS_PREFIX}${key}`);
}

module.exports = {
  isEncryptionAvailable,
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
