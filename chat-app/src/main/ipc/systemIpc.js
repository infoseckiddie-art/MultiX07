/* =============================================================
   main/ipc/systemIpc.js
   Ads, update checks, external links, app info.
============================================================= */

const { z } = require('zod');
const { shell } = require('electron');

const OpenExternalBody = z.object({
  url: z.string().trim().url().refine((u) => u.startsWith('https://'), 'Only https URLs are allowed'),
});

const CheckUpdatesBody = z.object({
  platform: z.enum(['windows', 'macos', 'linux']).default('windows'),
  currentVersion: z.string().optional(),
});

function isAllowedUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function register(ipcMain, wrap, { apiClient, sessionStore, config, webviewPreloadUrl }) {
  const channels = [];

  ipcMain.handle('system:get-active-ads', wrap(async () => {
    const ads = await apiClient.ads();
    return { success: true, data: { ads } };
  }));
  channels.push('system:get-active-ads');

  ipcMain.handle(
    'system:check-updates',
    wrap(async (raw = {}) => {
      const parsed = CheckUpdatesBody.parse(raw);
      const { APP_VERSION } = config;
      const currentVersion = parsed.currentVersion || APP_VERSION;
      const update = await apiClient.updates({ platform: parsed.platform, currentVersion });
      return { success: true, data: update };
    })
  );
  channels.push('system:check-updates');

  ipcMain.handle(
    'system:open-external',
    wrap(async (raw = {}) => {
      const parsed = OpenExternalBody.parse(raw);
      if (!isAllowedUrl(parsed.url)) {
        return { success: false, error: 'Only https URLs may be opened externally', code: 'URL_NOT_ALLOWED' };
      }
      await shell.openExternal(parsed.url);
      return { success: true };
    })
  );
  channels.push('system:open-external');

  ipcMain.handle('system:app-info', wrap(async () => {
    return {
      success: true,
      data: {
        version: config.APP_VERSION,
        platform: process.platform,
        arch: process.arch,
        apiBase: config.API_BASE_URL,
      },
    };
  }));
  channels.push('system:app-info');

  ipcMain.handle('system:webview-preload', wrap(async () => {
    return { success: true, data: { url: webviewPreloadUrl || '' } };
  }));
  channels.push('system:webview-preload');

  return { channels };
}

module.exports = { register };
