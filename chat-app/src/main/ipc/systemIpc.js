/* =============================================================
   main/ipc/systemIpc.js
   Ads, update checks, external links, app info.
============================================================= */

const { z } = require('zod');
const { shell, Notification } = require('electron');
const { isSecureOrLoopbackUrl } = require('../urlSecurity');

function isAllowedExternalUrl(value) {
  return isSecureOrLoopbackUrl(value);
}

const OpenExternalBody = z.object({
  url: z
    .string()
    .trim()
    .url()
    .refine((u) => isAllowedExternalUrl(u), 'Only HTTPS or loopback HTTP URLs are allowed'),
});

const CheckUpdatesBody = z.object({
  platform: z.enum(['windows', 'macos', 'linux']).default('windows'),
  currentVersion: z.string().optional(),
});

const NotifyUpdateBody = z.object({
  version: z.string().trim().min(1),
  url: z.string().trim().optional(),
});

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
    'system:notify-update',
    wrap(async (raw = {}) => {
      const parsed = NotifyUpdateBody.parse(raw);
      if (!Notification.isSupported()) {
        return { success: false, error: 'Native notifications are not supported', code: 'NOT_SUPPORTED' };
      }
      const notification = new Notification({
        title: 'MultiX Update',
        body: `MultiX v${parsed.version} is available`,
      });
      if (parsed.url && isAllowedExternalUrl(parsed.url)) {
        notification.on('click', () => {
          void shell.openExternal(parsed.url);
        });
      }
      notification.show();
      return { success: true };
    })
  );
  channels.push('system:notify-update');

  ipcMain.handle(
    'system:open-external',
    wrap(async (raw = {}) => {
      const parsed = OpenExternalBody.parse(raw);
      if (!isAllowedExternalUrl(parsed.url)) {
        return { success: false, error: 'Only HTTPS or loopback HTTP URLs may be opened externally', code: 'URL_NOT_ALLOWED' };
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
