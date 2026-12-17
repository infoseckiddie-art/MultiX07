/* =============================================================
   preload/index.js
   Strict contextBridge API for the renderer.

   Only allowlisted IPC channels are exposed, namespaced under
   window.multix.{auth,accounts,proxy,translate,system}. No raw
   ipcRenderer is leaked to the renderer world.
============================================================= */

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('multix', {
  auth: {
    activate: (payload) => invoke('desktop:activate', payload),
    getSession: () => invoke('desktop:status'),
    me: () => invoke('desktop:me'),
    logout: () => invoke('desktop:logout'),
    status: () => invoke('desktop:status'),
  },
  accounts: {
    list: () => invoke('accounts:list'),
    create: (payload) => invoke('accounts:create', payload),
    delete: (payload) => invoke('accounts:delete', payload),
    note: (accountId, note) => invoke('accounts:note', { accountId, note }),
    translatorGet: (accountId) => invoke('accounts:translator:get', { accountId }),
    translatorSet: (accountId, settings) => invoke('accounts:translator:set', { accountId, settings }),
  },
  proxy: {
    setPartitionProxy: (partitionName) => invoke('proxy:set-partition-proxy', { partitionName }),
    checkTorStatus: () => invoke('proxy:check-tor-status'),
    torStatus: () => invoke('proxy:tor-status'),
    toggleTor: (enabled) => invoke('proxy:toggle-tor', { enabled: typeof enabled === 'boolean' ? enabled : enabled?.enabled }),
    restartTor: () => invoke('proxy:restart-tor'),
    installMultiXVpn: () => invoke('proxy:installMultiXVpn'),
  },
  network: {
    getState: () => invoke('network:get-state'),
    setMode: (mode, payload = {}) => invoke('network:set-mode', { ...payload, mode }),
    cancelTor: () => invoke('network:cancel-tor'),
    cancelAll: () => invoke('network:cancel-all'),
    setRoutingScope: (scope) => invoke('network:set-routing-scope', { scope, routeAllPlatforms: scope === 'all' || scope === true }),
    setRouteAllPlatforms: (routeAllPlatforms) => invoke('network:set-routing-scope', { routeAllPlatforms: Boolean(routeAllPlatforms) }),
    apply: () => invoke('network:apply'),
    testConnection: () => invoke('network:test-connection'),
    setCustomProxy: (proxy) => invoke('network:set-custom-proxy', proxy),
    keysParse: (uri) => invoke('network:keys:parse', { uri }),
    keysList: () => invoke('network:keys:list'),
    keysSave: (name, uri) => invoke('network:keys:save', { name, uri }),
    keysDelete: (id) => invoke('network:keys:delete', { id }),
    keysSetActive: (id) => invoke('network:keys:set-active', { id }),
    getAccountNetwork: (accountId, partitionName) => invoke('network:get-account-network', {
      accountId,
      ...(partitionName ? { partitionName } : {}),
    }),
    setAccountNetwork: (payload = {}) => invoke('network:set-account-network', payload),
    clearAccountNetwork: (payload = {}) => invoke('network:clear-account-network', payload),
    listAccountNetworks: () => invoke('network:list-account-networks'),
    checkPartitionIp: (partitionName) => invoke('network:check-partition-ip', { partitionName }),
    reconnect: (mode) => invoke('network:reconnect', mode ? { mode } : {}),
    disconnect: () => invoke('network:disconnect'),
    warpStatus: () => invoke('network:warp-status'),
    warpRecheck: () => invoke('network:warp-recheck'),
    warpConnect: () => invoke('network:warp-connect'),
    warpDisconnect: () => invoke('network:warp-disconnect'),
    warpReconnect: () => invoke('network:warp-reconnect'),
    warpInstall: () => invoke('network:warp-install'),
    installMultiXVpn: () => invoke('proxy:installMultiXVpn'),
    onStatusChanged: (callback) => {
      const handler = (_event, snapshot) => { try { callback(snapshot); } catch { /* ignore */ } };
      ipcRenderer.on('network:status-changed', handler);
      return () => { try { ipcRenderer.removeListener('network:status-changed', handler); } catch { /* ignore */ } };
    },
    onProDowngrade: (callback) => {
      const handler = (_event, notice) => { try { callback(notice); } catch { /* ignore */ } };
      ipcRenderer.on('network:pro-downgrade', handler);
      return () => { try { ipcRenderer.removeListener('network:pro-downgrade', handler); } catch { /* ignore */ } };
    },
  },
  translate: {
    translateText: (from, to, text, extra = {}) =>
      invoke('translate:text', { ...extra, text, targetLang: to, sourceLang: from }),
    translate: (payload = {}) => invoke('translate:text', payload || {}),
    translateTextToEnglish: (text) => invoke('translate:text-to-english', { text }),
    getSettings: () => invoke('translate:settings:get'),
    setSettings: (settings) => invoke('translate:settings:set', settings || {}),
    status: () => invoke('translate:status'),
    test: (payload) => invoke('translate:test', payload || {}),
  },
  system: {
    getActiveAds: () => invoke('system:get-active-ads'),
    checkUpdates: (payload) => invoke('system:check-updates', payload),
    notifyUpdate: (payload) => invoke('system:notify-update', payload),
    openExternal: (url) => invoke('system:open-external', { url }),
    appInfo: () => invoke('system:app-info'),
    webviewPreload: () => invoke('system:webview-preload'),
  },
});

// Compatibility bridge used by the webview translator host and the legacy
// shared translator engine. Returns translated text directly and throws on
// failure so callers cannot mistake an empty result for a success.
contextBridge.exposeInMainWorld('electronAPI', {
  translate: (payload) => invoke('translate:text', payload || {}),
  translateDetailed: (payload) => invoke('translate:text', payload || {}),
  translateText: async (from, to, text, context) => {
    const result = await invoke('translate:text', {
      text,
      targetLang: to,
      sourceLang: from,
      ...(Array.isArray(context) && context.length ? { context } : {}),
    });
    if (!result || !result.success) {
      throw new Error((result && result.error) || 'translation failed');
    }
    const out = result.data && typeof result.data.text === 'string' ? result.data.text : '';
    if (!out) throw new Error('translation returned empty text');
    return out;
  },
  translateTextToEnglish: (text) => invoke('translate:text-to-english', { text }),
});
