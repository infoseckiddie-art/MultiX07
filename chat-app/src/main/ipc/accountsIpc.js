/* =============================================================
   main/ipc/accountsIpc.js
   Server-backed connected accounts with local presentation prefs.

   Account metadata, plan limits and ownership live in the MultiX backend.
   Notes and translator settings remain local to this device.
============================================================= */

const { session } = require('electron');
const { z } = require('zod');

// Electron partitions use an optional `persist:` prefix; the remainder must
// be a simple token so it cannot be used to reach arbitrary sessions.
const PARTITION_NAME_RE = /^(persist:)?[A-Za-z0-9_.-]+$/;

const CreateAccountBody = z.object({
  platform: z.string().trim().min(1).max(40).optional().default('telegram'),
  accountName: z.string().trim().min(1).max(120),
  partitionName: z.string().trim().min(1).max(120).regex(PARTITION_NAME_RE, 'Invalid partition name'),
  platformUrl: z.string().trim().max(500).optional().default(''),
});

const DeleteAccountBody = z.object({
  accountId: z.string().trim().min(1).optional(),
  partitionName: z.string().trim().min(1).max(120).regex(PARTITION_NAME_RE, 'Invalid partition name').optional(),
});

function accountPrefsKey(accountId) {
  return `account:${accountId}`;
}

const PLATFORM_ALIASES = {
  telegram: 'telegram',
  telegramweb: 'telegram',
  tg: 'telegram',
  whatsapp: 'whatsapp',
  whatsappweb: 'whatsapp',
  wa: 'whatsapp',
  gmail: 'gmail',
  googlemail: 'gmail',
  mail: 'gmail',
  facebook: 'facebook',
  fb: 'facebook',
  messenger: 'messenger',
  msgr: 'messenger',
  facebookmessenger: 'messenger',
  instagram: 'instagram',
  insta: 'instagram',
  ig: 'instagram',
  tiktok: 'tiktok',
  discord: 'discord',
  dc: 'discord',
};

function normalizePlatform(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  const compact = raw.replace(/[\s_.-]+/g, '');
  return PLATFORM_ALIASES[raw] || PLATFORM_ALIASES[compact] || raw;
}

function inferPlatform({ platformUrl = '', partitionName = '', platform = '' } = {}) {
  const explicit = normalizePlatform(platform);
  if (explicit) return explicit;
  const source = `${platformUrl} ${partitionName}`.toLowerCase();
  if (source.includes('telegram')) return 'telegram';
  if (source.includes('whatsapp')) return 'whatsapp';
  if (source.includes('mail.google') || source.includes('gmail')) return 'gmail';
  if (source.includes('messenger')) return 'messenger';
  if (source.includes('facebook')) return 'facebook';
  if (source.includes('instagram')) return 'instagram';
  if (source.includes('tiktok')) return 'tiktok';
  if (source.includes('discord')) return 'discord';
  return 'telegram';
}

function defaultTranslatorSettings(platform) {
  return {
    enabled: platform === 'telegram' || platform === 'whatsapp',
    autoTranslate: true,
    outgoingLanguage: 'en',
    incomingLanguage: 'my',
  };
}

// Per-account settings always win over defaults. In particular an explicit
// `enabled: false` must survive listing/restart and never be replaced by the
// platform default just because it is falsy.
function resolveTranslatorSettings(platform, stored) {
  const defaults = defaultTranslatorSettings(platform);
  if (!stored || typeof stored !== 'object') return defaults;
  const autoRaw = stored.autoTranslate !== undefined
    ? stored.autoTranslate
    : stored.outgoingAutoTranslate;
  return {
    enabled: stored.enabled === undefined ? defaults.enabled : stored.enabled === true,
    autoTranslate: autoRaw === undefined ? defaults.autoTranslate : autoRaw !== false,
    outgoingLanguage: stored.outgoingLanguage || stored.outgoingLang || defaults.outgoingLanguage,
    incomingLanguage: stored.incomingLanguage || stored.incomingLang || defaults.incomingLanguage,
  };
}

function mapAccount(raw, sessionStore, networkManager) {
  const accountId = String(raw._id || raw.id);
  const platform = inferPlatform(raw);
  const prefs = sessionStore.getPref(accountPrefsKey(accountId), {});
  return {
    accountId,
    id: accountId,
    platform,
    accountName: raw.accountName,
    partitionName: raw.partitionName,
    platformUrl: raw.platformUrl || '',
    note: prefs.note || '',
    translatorSettings: resolveTranslatorSettings(platform, prefs.translatorSettings),
    createdAt: raw.createdAt ? new Date(raw.createdAt).getTime() : Date.now(),
    active: false,
    network: networkManager && typeof networkManager.getAccountNetwork === 'function'
      ? networkManager.getAccountNetwork(accountId, raw.partitionName || null)
      : null,
  };
}

function effectiveAccountLimit(user, networkManager) {
  const configuredMax = Number(user && user.maxAccounts);
  const isPro = networkManager && typeof networkManager.isPro === 'function'
    ? networkManager.isPro()
    : false;
  // Never treat an expired/non-Pro cached user with maxAccounts === 0 as
  // unlimited: fall back to the 3-account Free limit per platform.
  return Number.isFinite(configuredMax) && (configuredMax > 0 || isPro)
    ? configuredMax
    : 3;
}

function lockedAccountIdsFor(user, accounts, networkManager) {
  const locked = new Set();
  const max = effectiveAccountLimit(user, networkManager);
  if (max === 0) return locked;

  const groups = new Map();
  for (const account of accounts || []) {
    if (!account) continue;
    const platform = normalizePlatform(account.platform);
    if (!groups.has(platform)) groups.set(platform, []);
    groups.get(platform).push(account);
  }
  for (const group of groups.values()) {
    const ordered = [...group].sort((a, b) => {
      const byCreated = (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
      if (byCreated !== 0) return byCreated;
      return String(a.accountId || '').localeCompare(String(b.accountId || ''));
    });
    ordered.slice(max).forEach((account) => locked.add(account.accountId));
  }
  return locked;
}

function register(ipcMain, wrap, { apiClient, sessionStore, config, networkManager }) {
  const channels = [];

  ipcMain.handle(
    'accounts:list',
      wrap(async () => {
        const { accounts, meta } = await apiClient.accounts();
        const mapped = accounts.map((account) => mapAccount(account, sessionStore, networkManager));
        const lockedIds = lockedAccountIdsFor(sessionStore.getUser(), mapped, networkManager);
        if (networkManager) {
          for (const account of mapped) {
            // Locked accounts (beyond the Free per-platform limit after Pro
            // expiry) must not register/apply network sessions until unlocked.
            if (lockedIds.has(account.accountId)) continue;
            networkManager.registerPartition(account.partitionName, account.platform, account.accountId);
            // Apply the current route before any webview for this partition is
            // attached/navigates, so startup/restore traffic never starts Direct.
            try {
              await networkManager.applyToPartition(account.partitionName);
            } catch (err) {
              console.error('[accounts:list] apply network failed:', err && err.message);
            }
          }
        }
        return { success: true, data: { accounts: mapped, meta } };
      })
  );
  channels.push('accounts:list');

  ipcMain.handle(
    'accounts:create',
    wrap(async (raw = {}) => {
      const parsed = CreateAccountBody.parse(raw);
      const platform = inferPlatform({
        platform: parsed.platform,
        platformUrl: parsed.platformUrl,
        partitionName: parsed.partitionName,
      });

      const user = sessionStore.getUser();
      const max = effectiveAccountLimit(user, networkManager);
      if (max !== 0) {
        const { accounts } = await apiClient.accounts();
        const platformCount = accounts.filter(
          (account) => inferPlatform(account) === platform
        ).length;
        if (platformCount >= max) {
          return {
            success: false,
            code: 'FORBIDDEN',
            error: `Free/Basic plan allows up to ${max} accounts per platform. Upgrade to Pro for unlimited accounts.`,
          };
        }
      }

      const created = await apiClient.createAccount({
        platform,
        accountName: parsed.accountName,
        partitionName: parsed.partitionName,
        platformUrl: parsed.platformUrl,
      });
      const account = mapAccount(created, sessionStore, networkManager);

      // Register + apply current network mode (networkManager replaces
      // fragmented per-partition Tor logic; persistence untouched).
      if (networkManager) {
        try {
          networkManager.registerPartition(account.partitionName, account.platform, account.accountId);
          await networkManager.applyToPartition(account.partitionName);
        } catch (err) {
          console.error('[accounts:create] apply network failed:', err && err.message);
        }
      }

      return { success: true, data: { account } };
    })
  );
  channels.push('accounts:create');

  ipcMain.handle(
    'accounts:delete',
    wrap(async (raw = {}) => {
      const parsed = DeleteAccountBody.parse(raw);
      if (!parsed.accountId && !parsed.partitionName) {
        return { success: false, error: 'accountId or partitionName required', code: 'BAD_REQUEST' };
      }

      // Only clear a partition that belongs to one of this user's accounts.
      if (parsed.partitionName) {
        let known = false;
        try {
          const { accounts } = await apiClient.accounts();
          known = accounts.some((account) => {
            if (String(account.partitionName || '') !== parsed.partitionName) return false;
            if (!parsed.accountId) return true;
            return String(account._id || account.id || '') === parsed.accountId;
          });
        } catch {
          known = false;
        }
        if (!known) {
          return { success: false, error: 'Unknown account partition', code: 'BAD_REQUEST' };
        }
      }

      await apiClient.deleteAccount({
        id: parsed.accountId,
        partitionName: parsed.partitionName,
      });

      if (parsed.partitionName) {
        try {
          const targetSession = session.fromPartition(parsed.partitionName);
          await targetSession.clearStorageData();
        } catch (err) {
          console.error('[accounts:delete] clearStorageData failed:', err && err.message);
        }
        if (networkManager) {
          try {
            await networkManager.clearAccountNetwork(parsed.accountId || null, parsed.partitionName);
          } catch { /* ignore */ }
          networkManager.unregisterPartition(parsed.partitionName);
        }
      }

      if (parsed.accountId) {
        sessionStore.deletePref(accountPrefsKey(parsed.accountId));
      }

      return { success: true, data: { deleted: true } };
    })
  );
  channels.push('accounts:delete');

  ipcMain.handle(
    'accounts:note',
    wrap(async ({ accountId, note } = {}) => {
      if (!accountId) {
        return { success: false, error: 'accountId required', code: 'BAD_REQUEST' };
      }
      const prefs = sessionStore.getPref(accountPrefsKey(accountId), {});
      prefs.note = note || '';
      sessionStore.setPref(accountPrefsKey(accountId), prefs);
      return { success: true, data: { note: prefs.note } };
    })
  );
  channels.push('accounts:note');

  ipcMain.handle(
    'accounts:translator:get',
    wrap(async ({ accountId } = {}) => {
      if (!accountId) {
        return { success: false, error: 'accountId required', code: 'BAD_REQUEST' };
      }
      const prefs = sessionStore.getPref(accountPrefsKey(accountId), {});
      let platform = '';
      if (!prefs.translatorSettings) {
        try {
          const { accounts } = await apiClient.accounts();
          const raw = (accounts || []).find((item) => String(item._id || item.id) === String(accountId));
          if (raw) platform = inferPlatform(raw);
        } catch { /* fall back to generic defaults */ }
      }
      const settings = resolveTranslatorSettings(platform, prefs.translatorSettings);
      return { success: true, data: { settings } };
    })
  );
  channels.push('accounts:translator:get');

  ipcMain.handle(
    'accounts:translator:set',
    wrap(async ({ accountId, settings } = {}) => {
      if (!accountId || !settings) {
        return { success: false, error: 'accountId and settings required', code: 'BAD_REQUEST' };
      }
      const prefs = sessionStore.getPref(accountPrefsKey(accountId), {});
      prefs.translatorSettings = { ...(prefs.translatorSettings || {}), ...settings };
      sessionStore.setPref(accountPrefsKey(accountId), prefs);
      return { success: true, data: { settings: prefs.translatorSettings } };
    })
  );
  channels.push('accounts:translator:set');

  return { channels };
}

module.exports = { register, inferPlatform };
