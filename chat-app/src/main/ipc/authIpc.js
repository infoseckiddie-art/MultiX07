/* =============================================================
   main/ipc/authIpc.js
   Invitation-code activation + Bearer desktop session management.
============================================================= */

const { z } = require('zod');

const ActivateBody = z.object({
  inviteCode: z.string().trim().min(8).max(64),
  deviceName: z.string().trim().max(100).optional().default('MultiX Desktop'),
  platform: z.string().trim().max(40).optional().default(process.platform),
  appVersion: z.string().trim().max(40).optional(),
});

function isNetworkError(err) {
  if (!err) return false;
  const msg = String(err.message || '');
  const code = err.code || (err.cause && err.cause.code) || '';
  return (
    msg.includes('fetch failed') ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('ENOTFOUND') ||
    msg.includes('ETIMEDOUT') ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT'
  );
}

function tokenExpiry(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return payload.exp ? new Date(payload.exp * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

function tokenExpired(tokens) {
  if (!tokens || !tokens.expiresAt) return false;
  return new Date(tokens.expiresAt).getTime() <= Date.now();
}

function sessionInfo(sessionStore) {
  return {
    deviceId: sessionStore.getDeviceId(),
    platform: process.platform,
  };
}

function register(ipcMain, wrap, { apiClient, sessionStore, networkManager, config }) {
  const channels = [];

  const syncPlanGuard = async () => {
    if (!networkManager || typeof networkManager.syncPlanGuard !== 'function') return;
    try { await networkManager.syncPlanGuard(); } catch { /* never block auth */ }
  };

  ipcMain.handle(
    'desktop:activate',
    wrap(async ({ inviteCode, deviceName, platform, appVersion } = {}) => {
      const parsed = ActivateBody.parse({ inviteCode, deviceName, platform, appVersion });
      const deviceId = sessionStore.getDeviceId();
      const result = await apiClient.activate({
        inviteCode: parsed.inviteCode,
        deviceId,
        deviceName: parsed.deviceName,
        platform: parsed.platform,
        appVersion: parsed.appVersion || config.APP_VERSION,
      });

      sessionStore.setTokens({
        accessToken: result.accessToken,
        expiresAt: tokenExpiry(result.accessToken),
      });
      const user = sessionStore.sanitizeUser(result.user);
      sessionStore.setUser(user);
      sessionStore.clearLicense();
      await syncPlanGuard();

      return {
        success: true,
        data: {
          accessToken: result.accessToken,
          user,
        },
      };
    })
  );
  channels.push('desktop:activate');

  const loadCurrentUser = async () => {
    const tokens = sessionStore.getTokens();
    if (!tokens || !tokens.accessToken) {
      return { activated: false, user: null, ...sessionInfo(sessionStore) };
    }

    if (tokenExpired(tokens)) {
      sessionStore.clearTokens();
      sessionStore.clearUser();
      sessionStore.clearLicense();
      await syncPlanGuard();
      return { activated: false, user: null, ...sessionInfo(sessionStore) };
    }

    try {
      const result = await apiClient.me();
      const user = sessionStore.sanitizeUser(result.user);
      sessionStore.setUser(user);
      await syncPlanGuard();
      return { activated: true, user, offline: false, ...sessionInfo(sessionStore) };
    } catch (err) {
      if (err && err.status === 401) {
        sessionStore.clearTokens();
        sessionStore.clearUser();
        sessionStore.clearLicense();
        await syncPlanGuard();
        return { activated: false, user: null, ...sessionInfo(sessionStore) };
      }
      if (isNetworkError(err)) {
        const cached = sessionStore.getUser();
        if (cached) {
          return { activated: true, user: cached, offline: true, ...sessionInfo(sessionStore) };
        }
        return {
          activated: false,
          user: null,
          offline: true,
          code: 'NETWORK_ERROR',
          error: 'Server unreachable',
          ...sessionInfo(sessionStore),
        };
      }
      throw err;
    }
  };

  ipcMain.handle(
    'desktop:status',
    wrap(async () => {
      const data = await loadCurrentUser();
      return { success: true, data };
    })
  );
  channels.push('desktop:status');

  ipcMain.handle(
    'desktop:me',
    wrap(async () => {
      const data = await loadCurrentUser();
      return { success: data.activated, data };
    })
  );
  channels.push('desktop:me');

  ipcMain.handle(
    'desktop:logout',
    wrap(async () => {
      try {
        await apiClient.logout();
      } finally {
        sessionStore.clearTokens();
        sessionStore.clearUser();
        sessionStore.clearLicense();
      }
      await syncPlanGuard();
      return { success: true, data: { loggedOut: true } };
    })
  );
  channels.push('desktop:logout');

  return { channels };
}

module.exports = { register };
