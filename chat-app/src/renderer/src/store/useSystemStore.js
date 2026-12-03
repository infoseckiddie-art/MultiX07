/* =============================================================
   renderer/store/useSystemStore.js
   Shared app/system metadata + unified network state.
   Consumes window.multix.proxy + window.multix.network and live
   `network:status-changed` broadcasts. No raw keys are stored.
============================================================= */

import { create } from 'zustand';

function bridge() {
  return typeof window !== 'undefined' ? window.multix : null;
}

const EMPTY_TOR = {
  status: 'stopped',
  connected: false,
  ip: '—',
  checking: false,
  available: null,
  binary: null,
  socks: null,
  torPort: null,
  bootstrapped: 0,
  error: null,
  toggling: false,
  restarting: false,
};

const EMPTY_NETWORK = {
  mode: 'system',
  routingScope: 'proxy-platforms',
  routeAllPlatforms: false,
  exitIp: null,
  country: null,
  latencyMs: null,
  checking: false,
  error: null,
  key: { activeKeyId: null, singBoxStatus: 'stopped', singBoxError: null, singBoxPort: null, proxyRules: null, profiles: [] },
  custom: null,
};

export const useSystemStore = create((set, get) => ({
  appInfo: { version: '2.0.0', platform: null, arch: null, loaded: false },
  tor: { ...EMPTY_TOR },
  network: { ...EMPTY_NETWORK },

  /* ---------- app info ---------- */
  loadAppInfo: async () => {
    if (get().appInfo.loaded) return get().appInfo;
    const api = bridge();
    if (!api || !api.system || !api.system.appInfo) return get().appInfo;
    try {
      const res = await api.system.appInfo();
      if (res && res.success && res.data) {
        const info = {
          version: res.data.version || '2.0.0',
          platform: res.data.platform || null,
          arch: res.data.arch || null,
          apiBase: res.data.apiBase || null,
          loaded: true,
        };
        set({ appInfo: info });
        return info;
      }
    } catch (err) {
      console.error('[system] appInfo failed:', err);
    }
    set((state) => ({ appInfo: { ...state.appInfo, loaded: true } }));
    return get().appInfo;
  },

  /* ---------- live network snapshot ---------- */
  applyNetworkStatus: (snapshot) => {
    if (!snapshot || typeof snapshot !== 'object') return;
    const snapTor = snapshot.tor || null;
    set((state) => {
      const torStatus = snapTor?.status ?? snapshot.status ?? state.tor.status;
      const torExit = snapshot.exitIp ?? snapTor?.exitIp ?? null;
      const connected = torStatus === 'running';
      return {
        tor: {
          ...state.tor,
          status: torStatus,
          connected,
          ip: torExit || (connected ? state.tor.ip : '—'),
          available: typeof snapTor?.available === 'boolean' ? snapTor.available : state.tor.available,
          binary: snapTor?.binary ?? state.tor.binary,
          socks: snapTor?.socks ?? state.tor.socks,
          torPort: snapTor?.torPort ?? state.tor.torPort,
          bootstrapped: snapTor?.bootstrapped ?? snapshot.torBootstrapped ?? state.tor.bootstrapped,
          error: snapshot.error ?? null,
        },
        network: {
          ...state.network,
          ...(snapshot.mode ? { mode: snapshot.mode } : {}),
          ...(snapshot.routingScope ? { routingScope: snapshot.routingScope } : {}),
          ...(snapshot.routeAllPlatforms != null ? { routeAllPlatforms: snapshot.routeAllPlatforms } : {}),
          ...(snapshot.checking != null ? { checking: snapshot.checking } : {}),
          ...(snapshot.key ? { key: { ...state.network.key, ...snapshot.key } } : {}),
          ...(snapshot.custom !== undefined ? { custom: snapshot.custom } : {}),
          country: snapshot.country !== undefined ? snapshot.country : state.network.country,
          latencyMs: snapshot.latencyMs !== undefined ? snapshot.latencyMs : state.network.latencyMs,
          exitIp: snapshot.exitIp !== undefined ? snapshot.exitIp : state.network.exitIp,
          error: snapshot.error ?? null,
        },
      };
    });
  },

  /* ---------- Tor status ---------- */
  refreshTorStatus: async () => {
    const api = bridge();
    if (!api || !api.proxy || !api.proxy.torStatus) return;
    try {
      const res = await api.proxy.torStatus();
      const data = res && res.data ? res.data : {};
      set((state) => ({
        tor: {
          ...state.tor,
          status: data.status || state.tor.status,
          available: typeof data.available === 'boolean' ? data.available : state.tor.available,
          binary: data.binary || state.tor.binary,
          socks: data.socks || state.tor.socks,
          torPort: data.torPort || state.tor.torPort,
          bootstrapped: data.bootstrapped ?? state.tor.bootstrapped,
          connected: data.status ? data.status === 'running' : state.tor.connected,
          ip: data.exitIp || (data.status === 'running' ? state.tor.ip : '—'),
        },
      }));
    } catch (err) {
      console.error('[system] torStatus failed:', err);
    }
  },

  checkTor: async () => {
    if (get().tor.checking) return;
    const api = bridge();
    if (!api || !api.proxy || !api.proxy.checkTorStatus) return;
    set((state) => ({ tor: { ...state.tor, checking: true, error: null } }));
    await get().refreshTorStatus();
    try {
      const res = await api.proxy.checkTorStatus();
      const connected = Boolean(res && res.connected);
      set((state) => ({
        tor: {
          ...state.tor,
          checking: false,
          connected,
          status: connected ? 'running' : (state.tor.status === 'running' ? 'stopped' : state.tor.status),
          ip: (res && res.ip) || '—',
          error: res && !res.connected && res.error ? res.error : null,
        },
      }));
    } catch (err) {
      set((state) => ({
        tor: { ...state.tor, checking: false, connected: false, ip: '—', error: err && err.message ? err.message : 'Tor check failed' },
      }));
    }
  },

  /* ---------- manual Tor ON/OFF (boolean, not nested) ---------- */
  toggleTor: async (enabled) => {
    const api = bridge();
    if (!api || !api.proxy || !api.proxy.toggleTor) return { success: false };
    const wanted = Boolean(enabled);
    set((state) => ({ tor: { ...state.tor, toggling: true, error: null } }));
    try {
      const res = await api.proxy.toggleTor(wanted);   // boolean
      const reason = res && res.data ? res.data.reason : null;
      await get().refreshTorStatus();
      if (!res || !res.success) {
        const message = reason === 'binary_missing'
          ? 'Tor binary is not available for this platform.'
          : (res && res.error) || (wanted ? 'Unable to change the Tor state.' : null);
        set((state) => ({
          tor: {
            ...state.tor,
            toggling: false,
            connected: false,
            ip: '—',
            // user stop is NEVER 'failed'
            status: wanted ? (reason === 'binary_missing' ? 'unavailable' : 'failed') : 'stopped',
            error: message,
          },
        }));
        return { success: false, reason, error: message };
      }
      if (!wanted) {
        // OFF -> immediate stopped, EXIT IP —
        set((state) => ({ tor: { ...state.tor, toggling: false, connected: false, status: 'stopped', ip: '—', error: null } }));
        return { success: true };
      }
      set((state) => ({ tor: { ...state.tor, toggling: false } }));
      return { success: true };
    } catch (err) {
      const message = err && err.message ? err.message : 'Unable to change the Tor state.';
      set((state) => ({
        tor: { ...state.tor, toggling: false, status: wanted ? state.tor.status : 'stopped', error: message },
      }));
      return { success: false, error: message };
    }
  },

  cancelTor: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.cancelTor) return { success: false };
    try {
      const res = await api.network.cancelTor();
      if (res && res.data) get().applyNetworkStatus(res.data);
      return res || { success: false };
    } catch (err) {
      return { success: false, error: err && err.message ? err.message : 'Unable to cancel Tor start.' };
    }
  },

  restartTor: async () => {
    const api = bridge();
    if (!api || !api.proxy || !api.proxy.restartTor) return { success: false };
    set((state) => ({ tor: { ...state.tor, restarting: true, error: null } }));
    try {
      const res = await api.proxy.restartTor();
      const reason = res && res.data ? res.data.reason : null;
      await get().refreshTorStatus();
      if (!res || !res.success) {
        const message = reason === 'binary_missing' ? 'Tor binary is not available for this platform.' : (res && res.error) || 'Tor restart failed.';
        set((state) => ({
          tor: { ...state.tor, restarting: false, status: reason === 'binary_missing' ? 'unavailable' : 'failed', error: message },
        }));
        return { success: false, reason, error: message };
      }
      set((state) => ({ tor: { ...state.tor, restarting: false } }));
      return { success: true };
    } catch (err) {
      const message = err && err.message ? err.message : 'Tor restart failed.';
      set((state) => ({ tor: { ...state.tor, restarting: false, error: message } }));
      return { success: false, error: message };
    }
  },

  /* ---------- unified network engine ---------- */
  loadNetworkState: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.getState) return;
    try {
      const res = await api.network.getState();
      if (res && res.success && res.data) get().applyNetworkStatus(res.data);
    } catch (err) { console.error('[system] network getState failed:', err); }
  },

  setMode: async (mode, payload = {}) => {
    const api = bridge();
    if (!api || !api.network || !api.network.setMode) return { success: false };
    try {
      const res = await api.network.setMode(mode, payload);
      if (res && res.data) get().applyNetworkStatus(res.data);
      return res || { success: false };
    } catch (err) { console.error('[system] setMode failed:', err); return { success: false }; }
  },

  setRoutingScope: async (scope) => {
    const api = bridge();
    if (!api || !api.network || !api.network.setRoutingScope) return { success: false };
    try {
      const res = await api.network.setRoutingScope(scope);
      if (res && res.data) get().applyNetworkStatus(res.data);
      return res || { success: false };
    } catch (err) { console.error('[system] setRoutingScope failed:', err); return { success: false }; }
  },

  testConnection: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.testConnection) return { success: false };
    try {
      const res = await api.network.testConnection();
      const data = res && res.data ? res.data : {};
      return data;
    } catch (err) { return { success: false, error: err && err.message }; }
  },

  loadKeyProfiles: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.keysList) return [];
    try {
      const res = await api.network.keysList();
      const profiles = res && res.data ? res.data.profiles || [] : [];
      set((state) => ({ network: { ...state.network, key: { ...state.network.key, profiles, activeKeyId: res.data.activeKeyId ?? state.network.key.activeKeyId } } }));
      return profiles;
    } catch { return []; }
  },
}));

// `connected` when tor running; expose helpers
export const selectTorConnected = (s) => s.tor.connected;
export const selectNetworkMode = (s) => s.network.mode;
