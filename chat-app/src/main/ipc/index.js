/* =============================================================
   main/ipc/index.js
   Register all IPC modules under a strict channel allowlist.
============================================================= */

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

let networkWarned = false;

function wrap(handler) {
  return async (_event, ...args) => {
    try {
      const result = await handler(...args);
      // Handlers may already return a { success } envelope.
      if (result && typeof result === 'object' && 'success' in result) {
        return result;
      }
      return { success: true, data: result };
    } catch (err) {
      // Backend unreachable is an expected runtime state, not a bug.
      if (isNetworkError(err)) {
        if (!networkWarned) {
          networkWarned = true;
          console.warn('[ipc] backend unreachable — running in offline mode (will retry)');
        }
        return { success: false, offline: true, code: 'NETWORK_ERROR', error: 'Server unreachable' };
      }
      console.error(`[ipc] ${handler.name || 'handler'} error:`, err && err.message);
      return {
        success: false,
        error: err && err.message ? String(err.message) : 'Internal error',
        code: err && err.code ? err.code : 'INTERNAL_ERROR',
      };
    }
  };
}

function registerIpc(ipcMain, { apiClient, sessionStore, torManager, networkManager, config, webviewPreloadUrl }) {
  const authIpc = require('./authIpc');
  const accountsIpc = require('./accountsIpc');
  const proxyIpc = require('./proxyIpc');
  const translateIpc = require('./translateIpc');
  const systemIpc = require('./systemIpc');

  const modules = [
    authIpc.register(ipcMain, wrap, { apiClient, sessionStore, networkManager, config }),
    accountsIpc.register(ipcMain, wrap, { apiClient, sessionStore, config, networkManager }),
    proxyIpc.register(ipcMain, wrap, { torManager, networkManager, config, sessionStore, apiClient }),
    translateIpc.register(ipcMain, wrap, { apiClient, sessionStore, config }),
    systemIpc.register(ipcMain, wrap, { apiClient, sessionStore, config, webviewPreloadUrl }),
  ];

  const channels = new Set();
  for (const mod of modules) {
    for (const channel of mod.channels) {
      if (channels.has(channel)) {
        throw new Error(`Duplicate IPC channel registered: ${channel}`);
      }
      channels.add(channel);
    }
  }

  return { channels: Array.from(channels) };
}

module.exports = { registerIpc, wrap };
