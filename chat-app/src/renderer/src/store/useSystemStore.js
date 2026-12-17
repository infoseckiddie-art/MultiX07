/* =============================================================
   renderer/store/useSystemStore.js
   Shared app/system metadata + unified 5-mode network state.
   Consumes window.multix.proxy + window.multix.network and live
   `network:status-changed` / `network:pro-downgrade` broadcasts.
   No raw proxy passwords or keys are ever stored here.
 ============================================================= */

import { create } from 'zustand';

function bridge() {
  return typeof window !== 'undefined' ? window.multix : null;
}

const UPDATE_PLATFORM_MAP = { win32: 'windows', darwin: 'macos', linux: 'linux' };
const DEFAULT_UPDATE_URL = 'https://multix07.com';

function readStored(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Best-effort preference persistence.
  }
}

function compareVersions(a, b) {
  const parse = (value) =>
    String(value || '')
      .trim()
      .replace(/^[vV]/, '')
      .split(/[-+]/, 1)[0]
      .split('.')
      .map((part) => Number(part) || 0);
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const l = left[i] || 0;
    const r = right[i] || 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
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

const EMPTY_MULTIX_VPN = {
  status: 'disconnected',
  installed: null,
  available: null,
  host: '127.0.0.1',
  port: 40000,
  proxyUrl: null,
  initiatedByApp: false,
  progress: 0,
  error: null,
  reason: null,
};

const EMPTY_NETWORK = {
  mode: 'direct',
  globalMode: 'direct',
  routingScope: 'proxy-platforms',
  routeAllPlatforms: false,
  exitIp: null,
  country: null,
  latencyMs: null,
  checking: false,
  error: null,
  key: {
    activeKeyId: null,
    singBoxStatus: 'stopped',
    singBoxError: null,
    singBoxPort: null,
    proxyRules: null,
    profiles: [],
  },
  custom: null,
  warp: { ...EMPTY_MULTIX_VPN },
  accountOverrides: {},
  failClosed: false,
  failClosedPartitions: [],
  isPro: false,
  notice: null,
  enginesStarting: true,
  enginesReady: false,
};

function mergeWarp(prevWarp, snapWarp) {
  if (!snapWarp || typeof snapWarp !== 'object') return prevWarp;
  return {
    ...prevWarp,
    ...snapWarp,
    installed: typeof snapWarp.installed === 'boolean' ? snapWarp.installed : prevWarp.installed,
    available: typeof snapWarp.available === 'boolean' ? snapWarp.available : prevWarp.available,
    host: snapWarp.host ?? prevWarp.host,
    port: snapWarp.port ?? prevWarp.port,
    initiatedByApp: typeof snapWarp.initiatedByApp === 'boolean' ? snapWarp.initiatedByApp : prevWarp.initiatedByApp,
    progress: typeof snapWarp.progress === 'number' ? snapWarp.progress : prevWarp.progress,
  };
}

export const useSystemStore = create((set, get) => ({
  appInfo: { version: '', platform: null, arch: null, loaded: false },
  tor: { ...EMPTY_TOR },
  network: { ...EMPTY_NETWORK },
  updateInfo: { hasUpdate: false, latestVersion: '', releaseNotes: '', downloadUrl: '', mandatory: false },
  bannerDismissed: false,
  updateBanner: { show: false, version: '', url: '', notes: '', mandatory: false },

  /* ---------- app info ---------- */
  loadAppInfo: async () => {
    if (get().appInfo.loaded) return get().appInfo;
    const api = bridge();
    if (!api || !api.system || !api.system.appInfo) return get().appInfo;
    try {
      const res = await api.system.appInfo();
      if (res && res.success && res.data) {
        const info = {
          version: res.data.version || '',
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

  /* ---------- desktop updates ---------- */
  setUpdateBanner: (banner) => set({ updateBanner: banner }),

  dismissUpdateBanner: () =>
    set((state) => ({
      bannerDismissed: true,
      updateBanner: { ...state.updateBanner, show: false },
    })),

  checkForUpdates: async () => {
    const api = bridge();
    if (!api || !api.system || !api.system.checkUpdates) return { hasUpdate: false };
    try {
      const infoRes = await api.system.appInfo?.();
      const info = infoRes && infoRes.success && infoRes.data ? infoRes.data : get().appInfo;
      const platform = UPDATE_PLATFORM_MAP[info.platform] || 'windows';
      const currentVersion = info.version || get().appInfo.version || '0.0.0';
      const res = await api.system.checkUpdates({ platform, currentVersion });
      const update = res && res.success ? res.data : null;
      if (!update || !(update.hasUpdate ?? update.updateAvailable)) {
        set((state) => ({
          updateInfo: { hasUpdate: false, latestVersion: '', releaseNotes: '', downloadUrl: '', mandatory: false },
          updateBanner: { ...state.updateBanner, show: false },
        }));
        return { hasUpdate: false };
      }

      const version = update.latestVersion || '';
      const mandatory = Boolean(update.isMandatory);
      const url = update.downloadUrl || DEFAULT_UPDATE_URL;
      const notes = update.releaseNotes || update.changelog || 'A new MultiX update is available.';

      set((state) => ({
        updateInfo: { hasUpdate: true, latestVersion: version, releaseNotes: notes, downloadUrl: url, mandatory },
        updateBanner: {
          ...state.updateBanner,
          show: mandatory || !state.bannerDismissed,
          version,
          url,
          notes,
          mandatory,
        },
      }));

      if (version && compareVersions(version, readStored('multix.notifiedUpdateVersion')) > 0) {
        writeStored('multix.notifiedUpdateVersion', version);
        try {
          await api.system.notifyUpdate?.({ version, url });
        } catch (err) {
          console.error('[system] update notification failed:', err);
        }
      }

      return update;
    } catch (err) {
      console.error('[system] update check failed:', err);
      return { hasUpdate: false, error: err && err.message ? err.message : 'Update check failed' };
    }
  },

  checkForUpdate: () => get().checkForUpdates(),

  /* ---------- live network snapshot ---------- */
  applyNetworkStatus: (snapshot) => {
    if (!snapshot || typeof snapshot !== 'object') return;
    const snapTor = snapshot.tor || null;
    const snapWarp = snapshot.warp || null;
    set((state) => {
      const torStatus = snapTor?.status ?? (snapshot.kind === 'tor' ? snapshot.status : undefined) ?? state.tor.status;
      const torExit = snapTor?.exitIp ?? snapshot.exitIp ?? null;
      const connected = torStatus === 'running';

      const nextMode = snapshot.mode || snapshot.globalMode || state.network.mode;
      const nextWarp = snapWarp
        ? mergeWarp(state.network.warp, snapWarp)
        : snapshot.kind === 'warp'
          ? mergeWarp(state.network.warp, snapshot)
          : state.network.warp;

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
          error: snapTor && snapTor.error !== undefined
            ? snapTor.error
            : (snapshot.kind === 'tor' && snapshot.error !== undefined ? snapshot.error : state.tor.error),
        },
        network: {
          ...state.network,
          ...(snapshot.mode || snapshot.globalMode ? { mode: nextMode, globalMode: nextMode } : {}),
          ...(snapshot.routingScope ? { routingScope: snapshot.routingScope } : {}),
          ...(snapshot.routeAllPlatforms != null ? { routeAllPlatforms: snapshot.routeAllPlatforms } : {}),
          ...(snapshot.checking != null ? { checking: snapshot.checking } : {}),
          ...(snapshot.key ? { key: { ...state.network.key, ...snapshot.key } } : {}),
          ...(snapshot.custom !== undefined ? { custom: snapshot.custom } : {}),
          ...(snapshot.accountOverrides && typeof snapshot.accountOverrides === 'object'
            ? { accountOverrides: snapshot.accountOverrides }
            : {}),
          ...(typeof snapshot.isPro === 'boolean' ? { isPro: snapshot.isPro } : {}),
          ...(typeof snapshot.enginesStarting === 'boolean' ? { enginesStarting: snapshot.enginesStarting } : {}),
          ...(typeof snapshot.enginesReady === 'boolean' ? { enginesReady: snapshot.enginesReady } : {}),
          ...(snapshot.failClosed != null ? { failClosed: Boolean(snapshot.failClosed) } : {}),
          ...(Array.isArray(snapshot.failClosedPartitions)
            ? { failClosedPartitions: snapshot.failClosedPartitions }
            : {}),
          ...(snapshot.notice ? { notice: snapshot.notice } : {}),
          warp: nextWarp,
          country: snapshot.country !== undefined ? snapshot.country : state.network.country,
          latencyMs: snapshot.latencyMs !== undefined ? snapshot.latencyMs : state.network.latencyMs,
          exitIp: snapshot.exitIp !== undefined ? snapshot.exitIp : state.network.exitIp,
          error: snapshot.error !== undefined ? snapshot.error : state.network.error,
        },
      };
    });
  },

  consumeNetworkNotice: () => set((state) => ({ network: { ...state.network, notice: null } })),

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

  /* ---------- manual Tor ON/OFF ---------- */
  toggleTor: async (enabled) => {
    const api = bridge();
    if (!api || !api.proxy || !api.proxy.toggleTor) return { success: false };
    const wanted = Boolean(enabled);
    set((state) => ({ tor: { ...state.tor, toggling: true, error: null } }));
    try {
      const res = await api.proxy.toggleTor(wanted);
      const reason = res && res.data ? res.data.reason : null;
      if (res && res.data && res.data.state) get().applyNetworkStatus(res.data.state);
      await get().refreshTorStatus();
      if (!res || !res.success) {
        const message = (res && (res.error || res.message))
          || (reason === 'binary_missing'
            ? 'Tor binary is not available for this platform.'
            : (wanted ? 'Unable to change the Tor state.' : null));
        set((state) => ({
          tor: {
            ...state.tor,
            toggling: false,
            connected: false,
            ip: '—',
            status: wanted ? (reason === 'binary_missing' ? 'unavailable' : 'failed') : 'stopped',
            error: message,
          },
        }));
        return { success: false, reason, error: message, code: res?.code };
      }
      if (!wanted) {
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

  /**
   * Immediately cancel any in-flight connect/install/probe and optimistically
   * clear transient "connecting/installing/checking" UI so buttons respond
   * instantly even before the main process round-trip completes.
   */
  cancelNetwork: async () => {
    const busyWarp = ['connecting', 'installing'].includes(get().network.warp.status);
    const busyTor = ['starting', 'installing', 'verifying'].includes(get().tor.status);
    set((state) => ({
      tor: busyTor
        ? { ...state.tor, status: 'stopped', connected: false, bootstrapped: 0, error: null, ip: '—' }
        : state.tor,
      network: {
        ...state.network,
        checking: false,
        error: null,
        warp: busyWarp
          ? { ...state.network.warp, status: 'disconnected', progress: 0, error: null, reason: null }
          : state.network.warp,
      },
    }));
    const api = bridge();
    if (!api || !api.network || !api.network.cancelAll) return { success: true };
    try {
      const res = await api.network.cancelAll();
      if (res && res.data) get().applyNetworkStatus(res.data);
      return res || { success: true };
    } catch (err) {
      return { success: false, error: err && err.message ? err.message : 'Unable to cancel the network operation.' };
    }
  },

  restartTor: async () => {
    const api = bridge();
    if (!api || !api.proxy || !api.proxy.restartTor) return { success: false };
    set((state) => ({ tor: { ...state.tor, restarting: true, error: null } }));
    try {
      const res = await api.proxy.restartTor();
      const reason = res && res.data ? res.data.reason : null;
      if (res && res.data && res.data.state) get().applyNetworkStatus(res.data.state);
      await get().refreshTorStatus();
      if (!res || !res.success) {
        const message = (res && res.error) || (reason === 'binary_missing' ? 'Tor binary is not available for this platform.' : 'Tor restart failed.');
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

  /* ---------- unified 5-mode network engine ---------- */
  loadNetworkState: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.getState) return;
    try {
      const res = await api.network.getState();
      if (res && res.success && res.data) get().applyNetworkStatus(res.data);
    } catch (err) { console.error('[system] network getState failed:', err); }
  },

  recheckWarpEngine: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.warpRecheck) return { success: false };
    try {
      const res = await api.network.warpRecheck();
      if (res && res.success && res.data) get().applyNetworkStatus({ warp: res.data });
      return res || { success: false };
    } catch (err) {
      console.error('[system] warpRecheck failed:', err);
      return { success: false, error: err && err.message ? err.message : 'Engine check failed.' };
    }
  },

  installMultiXVpn: async () => {
    const setupFailure = 'Unable to set up MultiX VPN right now. Please check your internet connection and try again.';
    const api = bridge();
    const install = api?.proxy?.installMultiXVpn || api?.network?.installMultiXVpn;
    if (!install) return { success: false, error: setupFailure };
    set((state) => ({
      network: {
        ...state.network,
        warp: {
          ...state.network.warp,
          status: 'installing',
          state: 'installing',
          progress: 0,
          error: null,
        },
      },
    }));
    try {
      const res = await install();
      if (res && res.data) get().applyNetworkStatus(res.data);
      else if (res && res.success) await get().loadNetworkState();
      if (res && res.success === false) {
        const cancelled = res.cancelled === true || res.reason === 'cancelled' || res.code === 'CANCELLED';
        if (cancelled) {
          set((state) => ({
            network: {
              ...state.network,
              warp: { ...state.network.warp, status: 'disconnected', progress: 0, error: null, reason: null },
              error: null,
            },
          }));
        } else {
          const message = res.error || res.message || setupFailure;
          set((state) => ({
            network: {
              ...state.network,
              warp: {
                ...state.network.warp,
                status: res.code === 'PRO_REQUIRED' ? state.network.warp.status : 'error',
                progress: 0,
                error: res.code === 'PRO_REQUIRED' ? null : message,
                reason: res.reason || state.network.warp.reason,
              },
              error: res.code === 'PRO_REQUIRED' ? state.network.error : message,
            },
          }));
        }
      }
      return res || { success: false, error: setupFailure };
    } catch {
      set((state) => ({
        network: {
          ...state.network,
          warp: {
            ...state.network.warp,
            status: 'error',
            progress: 0,
            error: setupFailure,
          },
          error: setupFailure,
        },
      }));
      return { success: false, error: setupFailure };
    }
  },

  setMode: async (mode, payload = {}) => {
    const api = bridge();
    if (!api || !api.network || !api.network.setMode) return { success: false };
    try {
      const res = await api.network.setMode(mode, payload);
      if (res && res.data) get().applyNetworkStatus(res.data);
      return res || { success: false };
    } catch (err) {
      console.error('[system] setMode failed:', err);
      return { success: false, error: err && err.message ? err.message : 'Network mode update failed.' };
    }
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
      if (data.success) {
        set((state) => ({
          network: {
            ...state.network,
            exitIp: data.exitIp ?? data.ip ?? state.network.exitIp,
            country: data.country ?? state.network.country,
            latencyMs: data.latencyMs ?? state.network.latencyMs,
            error: null,
          },
        }));
      }
      return data;
    } catch (err) { return { success: false, error: err && err.message }; }
  },

  reconnect: async (mode) => {
    const api = bridge();
    if (!api || !api.network || !api.network.reconnect) return { success: false };
    try {
      const res = await api.network.reconnect(mode);
      if (res && res.data) get().applyNetworkStatus(res.data);
      if (res && res.success === false) {
        const cancelled = res.cancelled === true || res.reason === 'cancelled' || res.code === 'CANCELLED';
        if (!cancelled) {
          const message = res.error || res.message || 'Unable to reconnect the selected network mode.';
          set((state) => ({
            network: {
              ...state.network,
              error: message,
              warp: (mode || state.network.mode) === 'multix_vpn'
                ? { ...state.network.warp, error: message, reason: res.reason || state.network.warp.reason }
                : state.network.warp,
            },
          }));
        }
      }
      return res || { success: false };
    } catch (err) {
      const message = err && err.message ? err.message : 'Unable to reconnect the selected network mode.';
      set((state) => ({ network: { ...state.network, error: message } }));
      return { success: false, error: message };
    }
  },

  disconnectNetwork: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.disconnect) return { success: false };
    try {
      const res = await api.network.disconnect();
      if (res && res.data) get().applyNetworkStatus(res.data);
      return res || { success: false };
    } catch (err) { return { success: false, error: err && err.message }; }
  },

  loadKeyProfiles: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.keysList) return [];
    try {
      const res = await api.network.keysList();
      const profiles = res && res.data ? res.data.profiles || [] : [];
      set((state) => ({
        network: {
          ...state.network,
          key: {
            ...state.network.key,
            profiles,
            activeKeyId: res && res.data ? (res.data.activeKeyId ?? state.network.key.activeKeyId) : state.network.key.activeKeyId,
          },
        },
      }));
      return profiles;
    } catch {
      return [];
    }
  },

  /* ---------- per-account routing ---------- */
  setAccountMode: async (accountId, partitionName, mode, customProxy) => {
    const api = bridge();
    if (!api || !api.network || !api.network.setAccountNetwork) return { success: false };
    try {
      const payload = { accountId, mode };
      if (partitionName) payload.partitionName = partitionName;
      if (customProxy) payload.customProxy = customProxy;
      const res = await api.network.setAccountNetwork(payload);
      if (res && res.data !== undefined) {
        set((state) => ({
          network: {
            ...state.network,
            accountOverrides: {
              ...state.network.accountOverrides,
              [accountId]: res.data,
            },
            error: res.success === false ? (res.error || res.message || null) : state.network.error,
          },
        }));
      }
      return res || { success: false };
    } catch (err) {
      return { success: false, error: err && err.message ? err.message : 'Account network update failed.' };
    }
  },

  clearAccountMode: async (accountId, partitionName) => {
    const api = bridge();
    if (!api || !api.network || !api.network.clearAccountNetwork) return { success: false };
    try {
      const payload = {};
      if (accountId) payload.accountId = accountId;
      if (partitionName) payload.partitionName = partitionName;
      const res = await api.network.clearAccountNetwork(payload);
      if (res && res.success) {
        set((state) => {
          const next = { ...state.network.accountOverrides };
          if (accountId) delete next[accountId];
          return { network: { ...state.network, accountOverrides: next } };
        });
      }
      return res || { success: false };
    } catch (err) { return { success: false, error: err && err.message }; }
  },

  loadAccountNetworks: async () => {
    const api = bridge();
    if (!api || !api.network || !api.network.listAccountNetworks) return {};
    try {
      const res = await api.network.listAccountNetworks();
      const overrides = res && res.success && res.data ? res.data : {};
      set((state) => ({ network: { ...state.network, accountOverrides: overrides } }));
      return overrides;
    } catch { return {}; }
  },
}));

export const selectTorConnected = (s) => s.tor.connected;
export const selectNetworkMode = (s) => s.network.mode;
